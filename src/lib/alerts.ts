import { db } from '@/lib/db'
import { notifyOrg } from './notify'
import { shouldFire, type AlertRuleLite } from './smart'

/*
  موتور ارزیابی هشدارهای هوشمند (نسخه ۹.۰)
  هر تیک زمان‌بند (۶۰ ثانیه) همه قواعد فعال همه سازمان‌ها سنجیده می‌شود.
  طراحی: برای هر سازمان یک‌بار متریک‌ها خوانده می‌شود (batch)، سپس قواعد همان
  سازمان روی متریک‌های آماده ارزیابی می‌شوند — بدون کوئری پرتکرار.
  آتش‌گرفتن قاعده → اعلان SMART_ALERT سازمانی + به‌روزرسانی lastFiredAt/lastValue.
  هر خطا فقط لاگ می‌شود — زمان‌بند هرگز به‌خاطر هشدارها نمی‌ایستد.
*/

const DAY_MS = 24 * 60 * 60 * 1000

export const ALERT_TYPES = [
  'OVERDUE_TOTAL_GT',
  'UNPAID_COUNT_GT',
  'WALLET_LT',
  'CHEQUE_DUE_7D',
  'REVENUE_DROP_PCT',
  'EXPENSE_30D_GT',
  // نسخه ۱۵.۰ — هشدارهای پیش‌بینانه
  'EXPECTED_CASH_30D_LT',
  'RUNWAY_DAYS_LT',
  // نسخه ۱۶.۰ — تمرکز درآمد و مواجهه چک پرداختنی
  'TOP1_SHARE_GT',
  'CHEQUE_ISSUED_30D_GT',
] as const
export type AlertTypeKey = (typeof ALERT_TYPES)[number]

// واحد هر نوع — برای اعتبارسنجی و متن اعلان
export const ALERT_UNIT: Record<AlertTypeKey, 'toman' | 'count' | 'percent'> = {
  OVERDUE_TOTAL_GT: 'toman',
  UNPAID_COUNT_GT: 'count',
  WALLET_LT: 'toman',
  CHEQUE_DUE_7D: 'count',
  REVENUE_DROP_PCT: 'percent',
  EXPENSE_30D_GT: 'toman',
  EXPECTED_CASH_30D_LT: 'toman',
  RUNWAY_DAYS_LT: 'count',
  TOP1_SHARE_GT: 'percent',
  CHEQUE_ISSUED_30D_GT: 'toman',
}

// سقف منطقی هر نوع — آستانه خارج از بازه در ورودی رد می‌شود
export function alertThresholdBounds(type: AlertTypeKey): { min: number; max: number } {
  switch (type) {
    case 'REVENUE_DROP_PCT':
      return { min: 1, max: 95 }
    case 'RUNWAY_DAYS_LT':
      return { min: 1, max: 365 }
    case 'UNPAID_COUNT_GT':
      return { min: 1, max: 100000 }
    case 'CHEQUE_DUE_7D':
      return { min: 1, max: 10000 }
    case 'TOP1_SHARE_GT':
      return { min: 1, max: 100 }
    default:
      return { min: 1, max: 5e12 }
  }
}

// ─── متریک‌های یک سازمان — یک‌بار خوانده می‌شوند و برای همه قواعد همان سازمان استفاده می‌شوند ───
type OrgMetrics = {
  overdueTotal: number
  unpaidCount: number
  walletBalance: number
  chequeDue7d: number
  paid30: number
  paidPrev30: number
  expense30: number
  /** افت درصدی پرداخت ۳۰ روزه نسبت به ۳۰ روز قبل آن — فقط وقتی دورهٔ قبل > ۰ معنا دارد */
  dropPct: number
  /** ورودی نقدی وزن‌دار ۳۰ روز آینده (نسخه ۱۵.۰ — فاکتورهای باز + چک دریافتی در دست) */
  expectedCash30d: number
  /** روزهای پوشش نقدینگی: موجودی ÷ میانگین هزینهٔ روزانه پنجرهٔ ۹۰ روزه (نسخه ۱۵.۰) */
  runwayDays: number
  /** سهم بزرگ‌ترین مشتری از پرداخت ۱۲ ماهه (درصد) (نسخه ۱۶.۰) */
  top1SharePct: number
  /** جمع چک پرداختنی در دست با سررسید تا ۳۰ روز آینده (نسخه ۱۶.۰) */
  chequeIssued30d: number
}

// وزن وصول هم‌سو با موتور تقویم نقدی (expectedcash.ts) — نسخهٔ سبک برای ارزیابی سریع
const CASH_WEIGHT: Record<'ISSUED' | 'SENT', number> = { ISSUED: 0.6, SENT: 0.8 }

async function loadOrgMetrics(orgId: string, now: Date): Promise<OrgMetrics> {
  const d30 = new Date(now.getTime() - 30 * DAY_MS)
  const d60 = new Date(now.getTime() - 60 * DAY_MS)
  const d7 = new Date(now.getTime() + 7 * DAY_MS)
  const d90 = new Date(now.getTime() - 90 * DAY_MS)
  const d30f = new Date(now.getTime() + 30 * DAY_MS)
  const d12 = new Date(now.getTime() - 365 * DAY_MS)

  const [openInvoices, paidInvoices, expenses90, wallet, cheques, paid12ByCustomer] = await Promise.all([
    db.invoice.findMany({
      where: { orgId, status: { in: ['ISSUED', 'SENT'] } },
      select: { total: true, dueDate: true, status: true },
      take: 20000,
    }),
    db.invoice.findMany({
      where: { orgId, status: 'PAID', paidAt: { gte: d60 } },
      select: { total: true, paidAt: true },
      take: 20000,
    }),
    db.expense.findMany({
      where: { orgId, spentAt: { gte: d90 } },
      select: { amount: true, spentAt: true },
      take: 20000,
    }),
    db.wallet.findUnique({ where: { orgId } }),
    db.cheque.findMany({
      // چک‌های در دست هر دو جهت تا ۳۰ روز آینده — بنیان هشدارهای پیش‌بینانه (نسخه ۱۵.۰)
      where: { orgId, status: 'IN_HAND', dueDate: { lte: d30f } },
      select: { amount: true, dueDate: true, direction: true },
      take: 10000,
    }),
    // نسخه ۱۶.۰ — سهم بزرگ‌ترین مشتری از پرداخت ۱۲ ماهه (تجمیع سبک گروه‌بندی‌شده)
    db.invoice.groupBy({
      by: ['customerId'],
      where: { orgId, status: 'PAID', paidAt: { gte: d12 } },
      _sum: { total: true },
    }),
  ])

  let overdueTotal = 0
  let unpaidCount = 0
  let expectedCash30d = 0
  for (const inv of openInvoices) {
    unpaidCount += 1
    if (inv.dueDate && inv.dueDate.getTime() < now.getTime()) overdueTotal += Number(inv.total)
    // ورودی وزن‌دار — سررسید تا ۳۰ روز آینده یا معوق (فشرده به امروز)
    if (!inv.dueDate || inv.dueDate.getTime() <= d30f.getTime()) {
      const w = CASH_WEIGHT[(inv.status as 'ISSUED' | 'SENT') ?? 'ISSUED'] ?? 0.6
      expectedCash30d += Number(inv.total) * w
    }
  }
  for (const ch of cheques) {
    const amount = Number(ch.amount)
    if (ch.direction === 'RECEIVED' && amount > 0) expectedCash30d += amount * 0.9
  }

  let paid30 = 0
  let paidPrev30 = 0
  for (const inv of paidInvoices) {
    const t = inv.paidAt!.getTime()
    if (t >= d30.getTime()) paid30 += Number(inv.total)
    else paidPrev30 += Number(inv.total)
  }
  const expense90 = expenses90.reduce((a, e) => a + Number(e.amount), 0)
  const expense30 = expenses90
    .filter((e) => e.spentAt.getTime() >= d30.getTime())
    .reduce((a, e) => a + Number(e.amount), 0)
  const walletBalance = Number(wallet?.balance ?? 0)
  const dailyExpense = expense90 / 90

  // نسخه ۱۶.۰ — سهم بزرگ‌ترین مشتری از پرداخت ۱۲ ماهه + مواجهه چک پرداختنی ۳۰ روزه
  const paid12Totals = paid12ByCustomer.map((r) => Number(r._sum.total ?? 0)).filter((v) => v > 0)
  const paid12Sum = paid12Totals.reduce((a, v) => a + v, 0)
  const top1SharePct = paid12Sum > 0 ? Math.round((Math.max(...paid12Totals) / paid12Sum) * 100) : 0
  const chequeIssued30d = cheques
    .filter((c) => c.direction === 'ISSUED')
    .reduce((a, c) => a + Number(c.amount), 0)

  return {
    overdueTotal,
    unpaidCount,
    walletBalance,
    chequeDue7d: cheques.filter((c) => c.direction === 'RECEIVED' && c.dueDate.getTime() >= now.getTime() && c.dueDate.getTime() <= d7.getTime()).length,
    paid30,
    paidPrev30,
    expense30,
    dropPct: paidPrev30 > 0 ? Math.round(((paidPrev30 - paid30) / paidPrev30) * 100) : 0,
    expectedCash30d: Math.round(expectedCash30d),
    runwayDays: dailyExpense > 0 ? Math.floor(walletBalance / dailyExpense) : 365,
    top1SharePct,
    chequeIssued30d: Math.round(chequeIssued30d),
  }
}

// مقدار قابل مقایسه هر نوع از متریک‌های سازمان
function metricValue(metrics: OrgMetrics, type: AlertTypeKey): number {
  switch (type) {
    case 'OVERDUE_TOTAL_GT':
      return metrics.overdueTotal
    case 'UNPAID_COUNT_GT':
      return metrics.unpaidCount
    case 'WALLET_LT':
      return metrics.walletBalance
    case 'CHEQUE_DUE_7D':
      return metrics.chequeDue7d
    case 'REVENUE_DROP_PCT':
      return metrics.dropPct
    case 'EXPENSE_30D_GT':
      return metrics.expense30
    case 'EXPECTED_CASH_30D_LT':
      return metrics.expectedCash30d
    case 'RUNWAY_DAYS_LT':
      return metrics.runwayDays
    case 'TOP1_SHARE_GT':
      return metrics.top1SharePct
    case 'CHEQUE_ISSUED_30D_GT':
      return metrics.chequeIssued30d
  }
}

// متن فارسی اعلان بر اساس نوع — مقدار و آستانه با واحد درست
export function alertMessage(type: AlertTypeKey, value: number, threshold: number): { title: string; body: string } {
  const faNum = (v: number) => v.toLocaleString('fa-IR')
  switch (type) {
    case 'OVERDUE_TOTAL_GT':
      return {
        title: 'هشدار: مطالبات سررسیدگذشته از حد گذشت',
        body: `جمع فاکتورهای سررسیدگذشته به ${faNum(value)} تومان رسید — آستانه تنظیم‌شده: ${faNum(threshold)} تومان. پیگیری وصول توصیه می‌شود.`,
      }
    case 'UNPAID_COUNT_GT':
      return {
        title: 'هشدار: تعداد فاکتورهای باز زیاد شد',
        body: `اکنون ${faNum(value)} فاکتور صادرشده/ارسال‌شده باز دارید — آستانه: ${faNum(threshold)}.`,
      }
    case 'WALLET_LT':
      return {
        title: 'هشدار: موجودی کیف پول کم است',
        body: `موجودی کیف پول به ${faNum(value)} تومان رسید — زیر آستانه ${faNum(threshold)} تومان. برای تمدید خودکار اشتراک شارژ کنید.`,
      }
    case 'CHEQUE_DUE_7D':
      return {
        title: 'هشدار: چک نزدیک سررسید',
        body: `${faNum(value)} چک دریافتی تا ۷ روز آینده سررسید می‌شود — آستانه تنظیم‌شده: ${faNum(threshold)} چک.`,
      }
    case 'REVENUE_DROP_PCT':
      return {
        title: 'هشدار: افت پرداخت نسبت به ماه قبل',
        body: `پرداخت ۳۰ روز اخیر ${faNum(value)}٪ کمتر از ۳۰ روز قبل آن است — آستانه هشدار: ${faNum(threshold)}٪.`,
      }
    case 'EXPENSE_30D_GT':
      return {
        title: 'هشدار: هزینه ۳۰ روزه از حد گذشت',
        body: `جمع هزینه‌های ۳۰ روز اخیر به ${faNum(value)} تومان رسید — آستانه: ${faNum(threshold)} تومان.`,
      }
    case 'EXPECTED_CASH_30D_LT':
      return {
        title: 'هشدار پیش‌بینانه: ورودی نقدی ۳۰ روز آینده کم است',
        body: `ورودی نقدی وزن‌دار ۳۰ روز آینده (فاکتورهای باز + چک‌های دریافتی) ${faNum(value)} تومان است — زیر آستانه ${faNum(threshold)} تومان. تسریع در وصول معوق‌ها توصیه می‌شود.`,
      }
    case 'RUNWAY_DAYS_LT':
      return {
        title: 'هشدار پیش‌بینانه: روزهای پوشش نقدینگی کم است',
        body: `با میانگین هزینهٔ روزانه، موجودی کیف پول فقط ${faNum(value)} روز پوشش می‌دهد — زیر آستانهٔ ${faNum(threshold)} روز. تنظیم مجدد چک‌ها و کاهش هزینهٔ غیرضروری توصیه می‌شود.`,
      }
    case 'TOP1_SHARE_GT':
      return {
        title: 'هشدار: وابستگی به یک مشتری بالاست',
        body: `سهم بزرگ‌ترین مشتری از پرداخت ۱۲ ماهه به ${faNum(value)}٪ رسید — آستانهٔ تنظیم‌شده: ${faNum(threshold)}٪. تنوع‌بخشی سبد مشتریان پایداری درآمد را تضمین می‌کند.`,
      }
    case 'CHEQUE_ISSUED_30D_GT':
      return {
        title: 'هشدار: مواجهه چک پرداختنی ۳۰ روز آینده سنگین است',
        body: `جمع چک‌های پرداختنی در دست با سررسید تا ۳۰ روز آینده ${faNum(value)} تومان است — آستانه: ${faNum(threshold)} تومان. تنظیم مجدد سررسیدها یا تأمین نقدینگی لازم است.`,
      }
  }
}

// برچسب فارسی نوع — برای UI فهرست قواعد
export const ALERT_TYPE_FA: Record<AlertTypeKey, string> = {
  OVERDUE_TOTAL_GT: 'مطالبات سررسیدگذشته',
  UNPAID_COUNT_GT: 'تعداد فاکتورهای باز',
  WALLET_LT: 'موجودی کیف پول',
  CHEQUE_DUE_7D: 'چک دریافتی نزدیک سررسید',
  REVENUE_DROP_PCT: 'افت پرداخت ۳۰ روزه (٪)',
  EXPENSE_30D_GT: 'هزینه ۳۰ روز اخیر',
  EXPECTED_CASH_30D_LT: 'ورودی نقدی مورد انتظار ۳۰ روز',
  RUNWAY_DAYS_LT: 'روزهای پوشش نقدینگی',
  TOP1_SHARE_GT: 'سهم بزرگ‌ترین مشتری (٪)',
  CHEQUE_ISSUED_30D_GT: 'مواجهه چک پرداختنی ۳۰ روز',
}

// ─── اجرای ارزیابی — از زمان‌بند و «سنجش در لحظه» فراخوانی می‌شود ───
export async function evaluateAlerts(): Promise<{ fired: number; evaluated: number }> {
  const now = new Date()
  const rules = await db.smartAlert.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' }, take: 2000 })
  if (rules.length === 0) return { fired: 0, evaluated: 0 }

  // گروه‌بندی بر اساس سازمان — متریک هر سازمان فقط یک‌بار خوانده می‌شود
  const byOrg = new Map<string, typeof rules>()
  for (const r of rules) {
    const list = byOrg.get(r.orgId) ?? []
    list.push(r)
    byOrg.set(r.orgId, list)
  }

  let fired = 0
  let evaluated = 0

  for (const [orgId, orgRules] of byOrg) {
    try {
      const metrics = await loadOrgMetrics(orgId, now)
      for (const rule of orgRules) {
        const type = rule.type as AlertTypeKey
        if (!ALERT_TYPES.includes(type)) continue
        const value = metricValue(metrics, type)
        evaluated += 1
        const lite: AlertRuleLite = { type, threshold: Number(rule.threshold), lastFiredAt: rule.lastFiredAt }
        if (!shouldFire(lite, value, now)) continue
        const msg = alertMessage(type, value, Number(rule.threshold))
        await notifyOrg(orgId, 'SMART_ALERT', msg.title, msg.body)
        await db.smartAlert.update({
          where: { id: rule.id },
          data: { lastFiredAt: now, lastValue: BigInt(Math.round(value)) },
        })
        fired += 1
      }
    } catch (error) {
      console.error('[alerts] خطای ارزیابی هشدارهای سازمان:', orgId, error)
    }
  }

  return { fired, evaluated }
}
