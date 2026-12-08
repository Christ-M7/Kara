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

export const ALERT_TYPES = ['OVERDUE_TOTAL_GT', 'UNPAID_COUNT_GT', 'WALLET_LT', 'CHEQUE_DUE_7D', 'REVENUE_DROP_PCT', 'EXPENSE_30D_GT'] as const
export type AlertTypeKey = (typeof ALERT_TYPES)[number]

// واحد هر نوع — برای اعتبارسنجی و متن اعلان
export const ALERT_UNIT: Record<AlertTypeKey, 'toman' | 'count' | 'percent'> = {
  OVERDUE_TOTAL_GT: 'toman',
  UNPAID_COUNT_GT: 'count',
  WALLET_LT: 'toman',
  CHEQUE_DUE_7D: 'count',
  REVENUE_DROP_PCT: 'percent',
  EXPENSE_30D_GT: 'toman',
}

// سقف منطقی هر نوع — آستانه خارج از بازه در ورودی رد می‌شود
export function alertThresholdBounds(type: AlertTypeKey): { min: number; max: number } {
  switch (type) {
    case 'REVENUE_DROP_PCT':
      return { min: 1, max: 95 }
    case 'UNPAID_COUNT_GT':
      return { min: 1, max: 100000 }
    case 'CHEQUE_DUE_7D':
      return { min: 1, max: 10000 }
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
}

async function loadOrgMetrics(orgId: string, now: Date): Promise<OrgMetrics> {
  const d30 = new Date(now.getTime() - 30 * DAY_MS)
  const d60 = new Date(now.getTime() - 60 * DAY_MS)
  const d7 = new Date(now.getTime() + 7 * DAY_MS)

  const [openInvoices, paidInvoices, expenses, wallet, cheques] = await Promise.all([
    db.invoice.findMany({
      where: { orgId, status: { in: ['ISSUED', 'SENT'] } },
      select: { total: true, dueDate: true },
      take: 20000,
    }),
    db.invoice.findMany({
      where: { orgId, status: 'PAID', paidAt: { gte: d60 } },
      select: { total: true, paidAt: true },
      take: 20000,
    }),
    db.expense.findMany({
      where: { orgId, spentAt: { gte: d30 } },
      select: { amount: true },
      take: 20000,
    }),
    db.wallet.findUnique({ where: { orgId } }),
    db.cheque.findMany({
      where: { orgId, direction: 'RECEIVED', status: 'IN_HAND', dueDate: { lte: d7, gte: now } },
      select: { id: true },
      take: 10000,
    }),
  ])

  let overdueTotal = 0
  let unpaidCount = 0
  for (const inv of openInvoices) {
    unpaidCount += 1
    if (inv.dueDate && inv.dueDate.getTime() < now.getTime()) overdueTotal += Number(inv.total)
  }
  let paid30 = 0
  let paidPrev30 = 0
  for (const inv of paidInvoices) {
    const t = inv.paidAt!.getTime()
    if (t >= d30.getTime()) paid30 += Number(inv.total)
    else paidPrev30 += Number(inv.total)
  }
  const expense30 = expenses.reduce((a, e) => a + Number(e.amount), 0)

  return {
    overdueTotal,
    unpaidCount,
    walletBalance: Number(wallet?.balance ?? 0),
    chequeDue7d: cheques.length,
    paid30,
    paidPrev30,
    expense30,
    dropPct: paidPrev30 > 0 ? Math.round(((paidPrev30 - paid30) / paidPrev30) * 100) : 0,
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
