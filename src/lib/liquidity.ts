/*
  موتور تراز نقدینگی روزانه کارا (نسخه ۱۷.۰ — نسل دهم چارت هوشمند)
  شبیه‌سازی روزانهٔ ماندهٔ نقدینگی در افق ۹۰ روزه از موجودی کیف پول:
    ورودی هر روز = فاکتورهای باز وزن‌دار (هم‌سو با موتور تقویم نقدی:
      SENT پایه ۰.۸ / ISSUED پایه ۰.۶ با کسر اعتبار تأخیر — همان invoiceCollectionWeight)
      + چک دریافتی در دست ۰.۹ بر سررسید
    خروجی هر روز = چک پرداختنی در دست ۱.۰ (الزام حقوقی) بر سررسید
      + هزینهٔ میانگین روزانهٔ واقعی (ورودی مستقیم — caller از سری ۱۲ ماهه یا پنجره ۹۰ روزه می‌سازد)
  کشف: کمترین مانده و روز آن، تعداد روزهای منفی، نخستین روز منفی و سه سطح سلامت:
    healthy (هیچ روز منفی) / watch (۱ تا ۷ روز منفی) / critical (بیش از ۷ روز منفی).
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

import { invoiceCollectionWeight } from './expectedcash'

export type LiquidityInvoiceInput = { amount: number; dueMs: number | null; status: 'ISSUED' | 'SENT' }
export type LiquidityChequeInput = { amount: number; dueMs: number; direction: 'RECEIVED' | 'ISSUED' }

export type LiquidityPoint = {
  /** روز افق ۱..۹۰ */
  day: number
  dateKey: string
  label: string
  inflow: number
  outflow: number
  /** مانده پایان روز — شامل هزینهٔ روزانه */
  balance: number
}

export type LiquidityLevel = 'healthy' | 'watch' | 'critical'

export type LiquidityResult = {
  horizonDays: number
  startBalance: number
  points: LiquidityPoint[]
  /** کمترین مانده در افق — می‌تواند منفی باشد */
  minBalance: number
  minDayLabel: string
  /** تعداد روزهایی که مانده منفی است */
  negativeDays: number
  /** برچسب نخستین روز منفی یا null */
  firstNegativeLabel: string | null
  totalInflow: number
  totalOutflow: number
  /** هزینهٔ میانگین روزانهٔ ورودی caller — در خروجی فقط برای نمایش */
  dailyExpense: number
  level: LiquidityLevel
  narrative: string[]
}

export const LIQUIDITY_HORIZON_DAYS = 90

const DAY_MS = 24 * 60 * 60 * 1000
const CHEQUE_WEIGHT: Record<'RECEIVED' | 'ISSUED', number> = { RECEIVED: 0.9, ISSUED: 1 }

const faNum = (v: number) => v.toLocaleString('fa-IR')
const faCompact = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

function dayLabel(d: Date): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'short' }).format(d)
  } catch {
    return d.toISOString().slice(5, 10)
  }
}

export const LIQUIDITY_LEVEL_FA: Record<LiquidityLevel, string> = {
  healthy: 'پایدار',
  watch: 'نیازمند مراقبت',
  critical: 'بحرانی',
}

/**
 * شبیه‌سازی روزانهٔ تراز نقدینگی ۹۰ روزه.
 * dailyExpense: هزینهٔ میانگین روزانهٔ واقعی سازمان (از سری هزینه) — صفر یعنی فقط چک‌ها خروجی دارند.
 * همیشه خروجی می‌دهد (برای سازمان خالی، خط صاف ماندهٔ کیف پول معنا دارد).
 */
export function buildLiquidityCurve(
  walletBalance: number,
  invoices: LiquidityInvoiceInput[],
  cheques: LiquidityChequeInput[],
  dailyExpense: number,
  now: Date,
): LiquidityResult {
  const nowMs = now.getTime()
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const horizon = LIQUIDITY_HORIZON_DAYS
  const safeExpense = Number.isFinite(dailyExpense) && dailyExpense > 0 ? dailyExpense : 0

  const buckets = Array.from({ length: horizon }, (_, i) => {
    const d = new Date(startOfToday + i * DAY_MS)
    return { dateKey: d.toISOString().slice(0, 10), label: dayLabel(d), inflow: 0, outflow: 0 }
  })

  let totalInflow = 0
  let totalOutflow = 0

  const addAt = (offset: number, inflow: number, outflow: number) => {
    const idx = Math.min(horizon - 1, Math.max(0, offset))
    buckets[idx].inflow += inflow
    buckets[idx].outflow += outflow
    totalInflow += inflow
    totalOutflow += outflow
  }

  for (const inv of invoices) {
    const amount = Number.isFinite(inv.amount) && inv.amount > 0 ? inv.amount : 0
    if (amount <= 0) continue
    if (inv.dueMs === null) continue // بدون سررسید خارج از شبیه‌سازی روزانه — در روایت گزارش می‌شود
    const w = invoiceCollectionWeight(inv.status, inv.dueMs, nowMs)
    let offset = Math.round((inv.dueMs - startOfToday) / DAY_MS)
    if (offset < 0) offset = 0 // سررسیدگذشته → وصول فوری
    if (offset >= horizon) continue
    addAt(offset, Math.round(amount * w), 0)
  }

  for (const ch of cheques) {
    const amount = Number.isFinite(ch.amount) && ch.amount > 0 ? ch.amount : 0
    if (amount <= 0) continue
    let offset = Math.round((ch.dueMs - startOfToday) / DAY_MS)
    if (offset < 0) offset = 0
    if (offset >= horizon) continue
    if (ch.direction === 'RECEIVED') addAt(offset, Math.round(amount * CHEQUE_WEIGHT.RECEIVED), 0)
    else addAt(offset, 0, Math.round(amount * CHEQUE_WEIGHT.ISSUED))
  }

  // مانده روزانه — هزینهٔ میانگین روزانه هر روز کسر می‌شود
  let balance = walletBalance
  const points: LiquidityPoint[] = buckets.map((b, i) => {
    const net = b.inflow - b.outflow - safeExpense
    balance += net
    return {
      day: i + 1,
      dateKey: b.dateKey,
      label: b.label,
      inflow: Math.round(b.inflow),
      outflow: Math.round(b.outflow + safeExpense),
      balance: Math.round(balance),
    }
  })

  let minPoint = points[0]
  let negativeDays = 0
  let firstNegative: LiquidityPoint | null = null
  for (const p of points) {
    if (p.balance < minPoint.balance) minPoint = p
    if (p.balance < 0) {
      negativeDays += 1
      if (firstNegative === null) firstNegative = p
    }
  }

  const level: LiquidityLevel = negativeDays === 0 ? 'healthy' : negativeDays <= 7 ? 'watch' : 'critical'

  const narrative: string[] = []
  narrative.push(
    `ماندهٔ پیش‌بینی از ${faCompact(walletBalance)} تومان شروع و در کمترین حالت به ${faCompact(minPoint.balance)} تومان در «${minPoint.label}» می‌رسد.`,
  )
  narrative.push(
    negativeDays === 0
      ? 'در هیچ روزی از افق ۹۰ روزه مانده منفی نمی‌شود — برنامهٔ نقدی پایدار است.'
      : `مانده در ${faNum(negativeDays)} روز منفی می‌شود؛ نخستین روز منفی «${firstNegative!.label}» است — ${faCompact(firstNegative!.balance)} تومان.`,
  )
  narrative.push(
    safeExpense > 0
      ? `هزینهٔ میانگین روزانهٔ واقعی ${faCompact(Math.round(safeExpense))} تومان در خروجی هر روز لحاظ شده است.`
      : 'هزینهٔ ثبت‌شده‌ای در پنجره نیست — خروجی فقط از چک‌های پرداختنی برآورد شده است.',
  )
  if (level !== 'healthy') {
    narrative.push('تسریع وصول معوق‌ها، تعیین سررسید فاکتورهای بدون تاریخ یا جابه‌جایی سررسید چک‌های پرداختنی، روزهای منفی را حذف می‌کند.')
  }

  return {
    horizonDays: horizon,
    startBalance: Math.round(walletBalance),
    points,
    minBalance: minPoint.balance,
    minDayLabel: minPoint.label,
    negativeDays,
    firstNegativeLabel: firstNegative?.label ?? null,
    totalInflow: Math.round(totalInflow),
    totalOutflow: Math.round(totalOutflow),
    dailyExpense: Math.round(safeExpense),
    level,
    narrative,
  }
}
