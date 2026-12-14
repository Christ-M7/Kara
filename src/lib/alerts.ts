import { db } from '@/lib/db'
import { notifyOrg } from './notify'
import { shouldFire, type AlertRuleLite } from './smart'
import { buildLiquidityCurve } from './liquidity'
import { buildExpenseBursts } from './expcat'
import { buildFinancialHealth } from './healthscore'
import { buildRevenueStability } from './stability'
import { last12Months } from './jalali'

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
  // نسخه ۱۷.۰ — شبیه‌سازی نقدینگی و جهش هزینه
  'LIQ_NEG_DAYS_GT',
  'EXP_BURST_RATIO_GT',
  // نسخه ۱۸.۰ — سلامت مالی جامع و وابستگی به قلم
  'HEALTH_SCORE_LT',
  'ITEM_DEP_GT',
  // نسخه ۱۹.۰ — دورهٔ وصول مطالبات و سهم مشتریان زیان‌ده
  'DSO_DAYS_GT',
  'LOSS_MAKER_SHARE_GT',
  // نسخهٔ ۲۰.۰ — نظم پرداخت، نشت تخفیف، پایداری درآمد و سوخت مطالبات
  'ONTIME_SHARE_LT',
  'DISCOUNT_PCT_GT',
  'STABILITY_SCORE_LT',
  'BAD_DEBT_PCT_GT',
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
  LIQ_NEG_DAYS_GT: 'count',
  EXP_BURST_RATIO_GT: 'percent',
  HEALTH_SCORE_LT: 'count',
  ITEM_DEP_GT: 'percent',
  DSO_DAYS_GT: 'count',
  LOSS_MAKER_SHARE_GT: 'percent',
  ONTIME_SHARE_LT: 'percent',
  DISCOUNT_PCT_GT: 'percent',
  STABILITY_SCORE_LT: 'count',
  BAD_DEBT_PCT_GT: 'percent',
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
    case 'LIQ_NEG_DAYS_GT':
      return { min: 1, max: 90 }
    case 'EXP_BURST_RATIO_GT':
      return { min: 110, max: 500 }
    case 'HEALTH_SCORE_LT':
      return { min: 10, max: 95 }
    case 'ITEM_DEP_GT':
      return { min: 40, max: 95 }
    case 'DSO_DAYS_GT':
      return { min: 15, max: 180 }
    case 'LOSS_MAKER_SHARE_GT':
      return { min: 10, max: 95 }
    case 'ONTIME_SHARE_LT':
      return { min: 30, max: 90 }
    case 'DISCOUNT_PCT_GT':
      return { min: 5, max: 60 }
    case 'STABILITY_SCORE_LT':
      return { min: 10, max: 95 }
    case 'BAD_DEBT_PCT_GT':
      return { min: 10, max: 95 }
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
  /** تعداد روزهای منفی شبیه‌سازی تراز نقدینگی ۹۰ روزه (نسخه ۱۷.۰) */
  liqNegativeDays: number
  /** بیشترین نسبت جهش هزینه دسته (درصد) — صفر یعنی بدون جهش (نسخه ۱۷.۰) */
  expenseBurstMaxPct: number
  /** نمرهٔ سلامت مالی جامع ۰..۱۰۰ — بی‌داده → ۱۰۰ (نسخه ۱۸.۰) */
  healthScoreLt: number
  /** سهم بزرگ‌ترین قلم فروش از درآمد پنجره ۱۲ ماهه (درصد) (نسخه ۱۸.۰) */
  itemTop1SharePct: number
  /** دورهٔ وصول مطالبات (روز) — ماندهٔ باز ÷ فروش روزانهٔ سه‌ماهه؛ بی‌داده → ۰ (نسخهٔ ۱۹.۰) */
  dsoDays: number
  /** سهم درآمد مشتریان زیان‌ده از پرداخت ۱۲ ماهه (درصد) (نسخهٔ ۱۹.۰) */
  lossMakerSharePct: number
  /** سهم پرداخت به‌موقع (درصد) — بی‌نمونهٔ سررسیددار → ۱۰۰ (نسخهٔ ۲۰.۰) */
  ontimeSharePct: number
  /** درصد نشت تخفیف از درآمد لیست اقلام جریان — بی‌لیست → ۰ (نسخهٔ ۲۰.۰) */
  discountLeakPct: number
  /** نمرهٔ پایداری درآمد ۰..۱۰۰ — بی‌داده → ۱۰۰ (نسخهٔ ۲۰.۰) */
  stabilityScore: number
  /** نرخ سوخت انتظاری مطالبات (درصد) — بی‌مانده → ۰ (نسخهٔ ۲۰.۰) */
  badDebtPct: number
}

// وزن وصول هم‌سو با موتور تقویم نقدی (expectedcash.ts) — نسخهٔ سبک برای ارزیابی سریع
const CASH_WEIGHT: Record<'ISSUED' | 'SENT', number> = { ISSUED: 0.6, SENT: 0.8 }

async function loadOrgMetrics(orgId: string, now: Date): Promise<OrgMetrics> {
  const d30 = new Date(now.getTime() - 30 * DAY_MS)
  const d60 = new Date(now.getTime() - 60 * DAY_MS)
  const d7 = new Date(now.getTime() + 7 * DAY_MS)
  const d90 = new Date(now.getTime() - 90 * DAY_MS)
  const d120 = new Date(now.getTime() - 120 * DAY_MS)
  const d365 = new Date(now.getTime() - 365 * DAY_MS)
  const d30f = new Date(now.getTime() + 30 * DAY_MS)
  const d12 = new Date(now.getTime() - 365 * DAY_MS)

  const [openInvoices, paidInvoices, expenses120, wallet, cheques, paid12ByCustomer, itemRows18] = await Promise.all([
    db.invoice.findMany({
      where: { orgId, status: { in: ['ISSUED', 'SENT'] } },
      select: { total: true, dueDate: true, status: true },
      take: 20000,
    }),
    db.invoice.findMany({
      // پنجرهٔ ۹۰ روزه — بنیان dropPct (۶۰ روز) + فروش روزانهٔ سه‌ماههٔ DSO (نسخهٔ ۱۹.۰)
      // پنجرهٔ ۳۶۵ روزه (نسخهٔ ۲۰.۰) — بنیان نظم پرداخت و سری ماهانهٔ پایداری؛
      // سبد‌های ۳۰/۶۰/۹۰ روزه در حلقهٔ پایین با فیلتر دقیق حفظ می‌شوند
      where: { orgId, status: 'PAID', paidAt: { gte: d12 } },
      select: { total: true, paidAt: true, dueDate: true },
      take: 20000,
    }),
    db.expense.findMany({
      // پنجرهٔ ۳۶۵ روزه — بنیان جهش هزینه (فیلتر ۱۲۰ روزه) + تخصیص سودآوری مشتریان (نسخهٔ ۱۹.۰)
      where: { orgId, spentAt: { gte: d365 } },
      select: { amount: true, spentAt: true, category: true },
      take: 20000,
    }),
    db.wallet.findUnique({ where: { orgId } }),
    db.cheque.findMany({
      // همهٔ چک‌های در دست هر دو جهت — بنیان هشدارهای پیش‌بینانه (۱۵.۰) + شبیه‌سازی نقدینگی (۱۷.۰)
      where: { orgId, status: 'IN_HAND' },
      select: { amount: true, dueDate: true, direction: true },
      take: 10000,
    }),
    // نسخه ۱۶.۰ — سهم بزرگ‌ترین مشتری از پرداخت ۱۲ ماهه (تجمیع سبک گروه‌بندی‌شده)
    db.invoice.groupBy({
      by: ['customerId'],
      where: { orgId, status: 'PAID', paidAt: { gte: d12 } },
      _sum: { total: true },
    }),
    // نسخه ۱۸.۰ — بنیان متریک وابستگی به قلم (اقلام جریان درآمد پنجره ۱۲ ماهه)
    db.invoiceItem.findMany({
      where: { invoice: { orgId, createdAt: { gte: d12 } } },
      select: { description: true, total: true, quantity: true, unitPrice: true, discount: true, invoice: { select: { status: true, createdAt: true } } },
      take: 20000,
    }),
  ])

  let overdueTotal = 0
  let unpaidCount = 0
  let expectedCash30d = 0
  let openSum18 = 0
  for (const inv of openInvoices) {
    unpaidCount += 1
    openSum18 += Number(inv.total)
    if (inv.dueDate && inv.dueDate.getTime() < now.getTime()) overdueTotal += Number(inv.total)
    // ورودی وزن‌دار — سررسید تا ۳۰ روز آینده یا معوق (فشرده به امروز)
    if (!inv.dueDate || inv.dueDate.getTime() <= d30f.getTime()) {
      const w = CASH_WEIGHT[(inv.status as 'ISSUED' | 'SENT') ?? 'ISSUED'] ?? 0.6
      expectedCash30d += Number(inv.total) * w
    }
  }
  for (const ch of cheques) {
    const amount = Number(ch.amount)
    // فقط چک دریافتی با سررسید درون افق ۳۰ روزه (کوئری اکنون همهٔ در دست‌ها است)
    if (ch.direction === 'RECEIVED' && amount > 0 && ch.dueDate.getTime() <= d30f.getTime()) expectedCash30d += amount * 0.9
  }

  let paid30 = 0
  let paidPrev30 = 0
  let paid90 = 0
  // نسخهٔ ۲۰.۰ — انباشتگرهای نظم پرداخت و سری ماهانهٔ پایداری
  const monthWindow = last12Months(now)
  const monthKeys = monthWindow.map((m) => m.key)
  const monthIdx = new Map(monthKeys.map((k, i) => [k, i]))
  const stabilityBuckets = new Array(12).fill(0) as number[]
  let ontimeSamples = 0
  let ontimeHits = 0
  for (const inv of paidInvoices) {
    const t = inv.paidAt!.getTime()
    const amount = Number(inv.total)
    if (t >= d90.getTime()) paid90 += amount
    if (t >= d30.getTime()) paid30 += amount
    else if (t >= d60.getTime()) paidPrev30 += amount
    // پایداری — سری ماهانهٔ پرداخت پنجرهٔ ۱۲ ماهه
    const mk = inv.paidAt!.toISOString().slice(0, 7)
    const si = monthIdx.get(mk)
    if (si !== undefined) stabilityBuckets[si] += amount
    // نظم پرداخت — فقط فاکتورهای دارای سررسید؛ پرداخت پیش یا در روز سررسید = به‌موقع
    if (inv.dueDate) {
      const late = Math.max(0, Math.round((t - inv.dueDate.getTime()) / DAY_MS))
      ontimeSamples += 1
      if (late === 0) ontimeHits += 1
    }
  }
  const expense90 = expenses120
    .filter((e) => e.spentAt.getTime() >= d90.getTime())
    .reduce((a, e) => a + Number(e.amount), 0)
  const expense30 = expenses120
    .filter((e) => e.spentAt.getTime() >= d30.getTime())
    .reduce((a, e) => a + Number(e.amount), 0)
  // نسخهٔ ۱۹.۰ — جمع هزینهٔ پنجرهٔ ۱۲ ماهه برای تخصیص سودآوری مشتریان
  const expense12 = expenses120.reduce((a, e) => a + Number(e.amount), 0)
  const walletBalance = Number(wallet?.balance ?? 0)
  const dailyExpense = expense90 / 90

  // نسخه ۱۶.۰ — سهم بزرگ‌ترین مشتری از پرداخت ۱۲ ماهه + مواجهه چک پرداختنی ۳۰ روزه
  const paid12Totals = paid12ByCustomer.map((r) => Number(r._sum.total ?? 0)).filter((v) => v > 0)
  const paid12Sum = paid12Totals.reduce((a, v) => a + v, 0)
  const top1SharePct = paid12Sum > 0 ? Math.round((Math.max(...paid12Totals) / paid12Sum) * 100) : 0
  const chequeIssued30d = cheques
    .filter((c) => c.direction === 'ISSUED' && c.dueDate.getTime() <= d30f.getTime())
    .reduce((a, c) => a + Number(c.amount), 0)

  // نسخه ۱۷.۰ — شبیه‌سازی تراز نقدینگی (روزهای منفی) + کشف جهش هزینه
  const liquidity17 = buildLiquidityCurve(
    walletBalance,
    openInvoices.map((inv) => ({
      amount: Number(inv.total),
      dueMs: inv.dueDate ? inv.dueDate.getTime() : null,
      status: (inv.status as 'ISSUED' | 'SENT') ?? 'ISSUED',
    })),
    cheques.map((ch) => ({ amount: Number(ch.amount), dueMs: ch.dueDate.getTime(), direction: ch.direction as 'RECEIVED' | 'ISSUED' })),
    expense90 / 90,
    now,
  )
  const bursts17 = buildExpenseBursts(
    // پنجرهٔ ۱۲۰ روزه — قرارداد ثابت جهش هزینه (۳۰ روز + سه دورهٔ قبل)
    expenses120.filter((e) => e.spentAt.getTime() >= d120.getTime()).map((e) => ({ category: e.category, amount: Number(e.amount), spentMs: e.spentAt.getTime() })),
    now.getTime(),
  )

  // نسخه ۱۸.۰ — نمرهٔ سلامت مالی جامع (سبک، از متریک‌های موجود) + سهم قلم نخست
  const health18 = buildFinancialHealth({
    runwayMonths: dailyExpense > 0 ? walletBalance / dailyExpense : null,
    overdueSharePct: openSum18 > 0 ? Math.round((overdueTotal / openSum18) * 100) : 0,
    profitMarginPct: paid30 > 0 ? Math.round(((paid30 - expense30) / paid30) * 100) : null,
    top1SharePct,
    paidDeltaPct: paidPrev30 > 0 ? Math.round(((paid30 - paidPrev30) / paidPrev30) * 100) : null,
  })
  const itemGroups18 = new Map<string, number>()
  let itemSum18 = 0
  for (const it of itemRows18) {
    const st = (it.invoice as { status?: string } | undefined)?.status
    if (st !== 'ISSUED' && st !== 'SENT' && st !== 'PAID') continue
    const total = Number(it.total)
    if (!(total > 0)) continue
    const desc = String(it.description ?? '').replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim()
    if (!desc) continue
    itemGroups18.set(desc, (itemGroups18.get(desc) ?? 0) + total)
    itemSum18 += total
  }
  const itemTop1 = [...itemGroups18.values()].sort((a, b) => b - a)[0] ?? 0

  // نسخهٔ ۱۹.۰ — DSO: ماندهٔ باز ÷ فروش روزانهٔ سه‌ماهه + سهم مشتریان زیان‌ده
  // زیان‌ده = سهم پرداخت < نسبت هزینه به درآمد — همان قرارداد موتور custprofit
  const expenseRatio12 = paid12Sum > 0 && expense12 > 0 ? expense12 / paid12Sum : 0
  let lossRevenue12 = 0
  for (const t of paid12Totals) {
    if (expenseRatio12 > 0 && t / paid12Sum < expenseRatio12) lossRevenue12 += t
  }
  const dsoDays = paid90 > 0 ? Math.round(openSum18 / (paid90 / 90)) : 0
  const lossMakerSharePct = paid12Sum > 0 ? Math.round((lossRevenue12 / paid12Sum) * 100) : 0

  // نسخهٔ ۲۰.۰ — نظم پرداخت، نشت تخفیف، پایداری درآمد و سوخت مطالبات
  const ontimeSharePct = ontimeSamples > 0 ? Math.round((ontimeHits / ontimeSamples) * 100) : 100
  let discList = 0
  let discNet = 0
  for (const it of itemRows18) {
    const st = (it.invoice as { status?: string } | undefined)?.status
    if (st !== 'ISSUED' && st !== 'SENT' && st !== 'PAID') continue
    const list = Number(it.quantity) * Number(it.unitPrice)
    const net = Number(it.total)
    if (!(list > 0)) continue
    discList += list
    discNet += net
  }
  const discountLeakPct = discList > 0 ? Math.max(0, Math.round(((discList - discNet) / discList) * 100)) : 0
  const stability20 = buildRevenueStability(
    monthWindow.map((m, i) => ({ key: m.key, label: m.label, paidTotal: stabilityBuckets[i] })),
  )
  // سوخت مطالبات — همان وزن‌های قطعی موتور baddebt روی فاکتورهای باز
  const LOSS_WEIGHT = { current: 5, d1_30: 15, d31_60: 35, d61_90: 60, d90plus: 85 } as const
  let badLoss = 0
  for (const inv of openInvoices) {
    const daysLate = inv.dueDate ? Math.floor((now.getTime() - inv.dueDate.getTime()) / DAY_MS) : 0
    const bk = daysLate <= 0 ? 'current' : daysLate <= 30 ? 'd1_30' : daysLate <= 60 ? 'd31_60' : daysLate <= 90 ? 'd61_90' : 'd90plus'
    badLoss += (Number(inv.total) * LOSS_WEIGHT[bk]) / 100
  }
  const badDebtPct = openSum18 > 0 ? Math.round((badLoss / openSum18) * 100) : 0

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
    liqNegativeDays: liquidity17.negativeDays,
    expenseBurstMaxPct: bursts17[0]?.ratioPct ?? 0,
    healthScoreLt: health18?.score ?? 100,
    itemTop1SharePct: itemSum18 > 0 ? Math.round((itemTop1 / itemSum18) * 100) : 0,
    dsoDays,
    lossMakerSharePct,
    ontimeSharePct,
    discountLeakPct,
    stabilityScore: stability20?.score ?? 100,
    badDebtPct,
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
    case 'LIQ_NEG_DAYS_GT':
      return metrics.liqNegativeDays
    case 'EXP_BURST_RATIO_GT':
      return metrics.expenseBurstMaxPct
    case 'HEALTH_SCORE_LT':
      return metrics.healthScoreLt
    case 'ITEM_DEP_GT':
      return metrics.itemTop1SharePct
    case 'DSO_DAYS_GT':
      return metrics.dsoDays
    case 'LOSS_MAKER_SHARE_GT':
      return metrics.lossMakerSharePct
    case 'ONTIME_SHARE_LT':
      return metrics.ontimeSharePct
    case 'DISCOUNT_PCT_GT':
      return metrics.discountLeakPct
    case 'STABILITY_SCORE_LT':
      return metrics.stabilityScore
    case 'BAD_DEBT_PCT_GT':
      return metrics.badDebtPct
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
    case 'LIQ_NEG_DAYS_GT':
      return {
        title: 'هشدار: روزهای منفی نقدینگی در افق ۹۰ روزه',
        body: `شبیه‌سازی تراز نقدینگی در ${faNum(value)} روز منفی می‌شود — آستانهٔ تنظیم‌شده: ${faNum(threshold)} روز. تسریع وصول معوق‌ها یا جابه‌جایی سررسید چک‌های پرداختنی توصیه می‌شود.`,
      }
    case 'EXP_BURST_RATIO_GT':
      return {
        title: 'هشدار: جهش هزینه در یک دسته',
        body: `هزینهٔ ۳۰ روز اخیر یک دسته ${faNum(value)}٪ میانگین سه دورهٔ قبل آن است — آستانه: ${faNum(threshold)}٪. بازبینی و بودجه‌بندی آن دسته توصیه می‌شود.`,
      }
    case 'HEALTH_SCORE_LT':
      return {
        title: 'هشدار: نمرهٔ سلامت مالی زیر حد گذشت',
        body: `نمرهٔ جامع سلامت مالی سازمان به ${faNum(value)} از ۱۰۰ رسید — آستانهٔ تنظیم‌شده: ${faNum(threshold)}. ابعاد ضعیف در کارت سلامت مالی داشبورد تفکیک شده‌اند.`,
      }
    case 'ITEM_DEP_GT':
      return {
        title: 'هشدار: وابستگی درآمد به یک قلم فروش',
        body: `سهم بزرگ‌ترین قلم فروش از درآمد پنجرهٔ ۱۲ ماهه به ${faNum(value)}٪ رسید — آستانه: ${faNum(threshold)}٪. پرورش اقلام جایگزین ریسک توقف فروش را کم می‌کند.`,
      }
    case 'DSO_DAYS_GT':
      return {
        title: 'هشدار: دورهٔ وصول مطالبات بلند شده',
        body: `ماندهٔ باز معادل ${faNum(value)} روز فروش با فروش روزانهٔ سه‌ماه اخیر است — آستانهٔ تنظیم‌شده: ${faNum(threshold)} روز. پیگیری هدفمند سررسیدها و پیش‌پرداخت، سرمایهٔ در مطالبات قفل‌شده را آزاد می‌کند.`,
      }
    case 'ONTIME_SHARE_LT':
      return {
        title: 'هشدار: نظم پرداخت مشتریان افت کرده',
        body: `تنها ${faNum(value)}٪ پرداخت‌های دارای سررسید به‌موقع بسته شده‌اند — آستانهٔ تنظیم‌شده: ${faNum(threshold)}٪. یادآوری پیش از سررسید و پیش‌پرداخت، دیرکرد مزمن را قطع می‌کند.`,
      }
    case 'DISCOUNT_PCT_GT':
      return {
        title: 'هشدار: نشت درآمد با تخفیف سنگین شده',
        body: `${faNum(value)}٪ از درآمد لیست اقلام به قالب تخفیف واگذار شده — آستانه: ${faNum(threshold)}٪. سقف تخفیف نقش‌ها و حداقل حاشیه تعیین کنید.`,
      }
    case 'STABILITY_SCORE_LT':
      return {
        title: 'هشدار: پایداری درآمد زیر حد گذشت',
        body: `نمرهٔ پایداری درآمد پنجرهٔ ۱۲ ماهه به ${faNum(value)} از ۱۰۰ رسید — آستانهٔ تنظیم‌شده: ${faNum(threshold)}. قرارداد تکراری و اشتراک، پایهٔ درآمد را پایدار می‌کند.`,
      }
    case 'BAD_DEBT_PCT_GT':
      return {
        title: 'هشدار: ریسک سوخت مطالبات بالا',
        body: `در سناریوی بد ${faNum(value)}٪ از مطالبات باز سوخت انتظاری دارد — آستانهٔ تنظیم‌شده: ${faNum(threshold)}٪. وصول فوری سنی‌های کهنه یا مذاکره تسویه لازم است.`,
      }
    case 'LOSS_MAKER_SHARE_GT':
      return {
        title: 'هشدار: سهم مشتریان زیان‌ده بالاست',
        body: `${faNum(value)}٪ از درآمد پنجرهٔ ۱۲ ماهه از مشتریانی است که زیر بار هزینهٔ تخصیص‌یافته‌اند — آستانه: ${faNum(threshold)}٪. بازنگری قیمت‌گذاری یا کوچک‌سازی سرویس این سبد توصیه می‌شود.`,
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
  LIQ_NEG_DAYS_GT: 'روزهای منفی نقدینگی ۹۰ روزه',
  EXP_BURST_RATIO_GT: 'جهش هزینه دسته (٪)',
  HEALTH_SCORE_LT: 'نمرهٔ سلامت مالی (کمتر از)',
  ITEM_DEP_GT: 'سهم بزرگ‌ترین قلم فروش (٪)',
  DSO_DAYS_GT: 'دورهٔ وصول مطالبات (روز)',
  LOSS_MAKER_SHARE_GT: 'سهم مشتریان زیان‌ده (٪)',
  ONTIME_SHARE_LT: 'سهم پرداخت به‌موقع (کمتر از ٪)',
  DISCOUNT_PCT_GT: 'نشت تخفیف از درآمد لیست (٪)',
  STABILITY_SCORE_LT: 'نمرهٔ پایداری درآمد (کمتر از)',
  BAD_DEBT_PCT_GT: 'نرخ سوخت انتظاری مطالبات (٪)',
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
