/*
  موتور نقدی مورد انتظار کارا (نسخه ۱۵.۰ — نسل هشتم چارت هوشمند)
  تقویم ۹۰ روزه ورودی/خروجی نقدی با «وزن احتمال» قطعی:
    - فاکتور ارسال‌شده (SENT): پایه ۰.۸ — فاکتور صادرشده (ISSUED): پایه ۰.۶
    - کسر اعتبار به‌ازای هر ماه تأخیر سررسیدگذشته: ضریب ۰.۸۵ (کف ۰.۱۵)
    - چک دریافتی در دست: ۰.۹ — چک پرداختنی در دست: ۱.۰ (الزام حقوقی)
  فاکتورهای سررسیدگذشته به «امروز» فشرده می‌شوند (اولویت وصول فوری) و
  فاکتورهای بدون سررسید از تقویم خارج و فقط در روایت گزارش می‌شوند.
  خروجی کاملاً قطعی و تکرارپذیر است — هیچ مدل زبانی در اعداد دخالت ندارد.
*/

export type ExpectedCashInvoiceInput = { amount: number; dueMs: number | null; status: 'ISSUED' | 'SENT' }
export type ExpectedCashChequeInput = { amount: number; dueMs: number; direction: 'RECEIVED' | 'ISSUED' }

export type ExpectedCashPoint = {
  dayIndex: number
  dateKey: string
  label: string
  inflow: number
  outflow: number
  net: number
  cumulative: number
}

export type ExpectedCash = {
  horizonDays: number
  points: ExpectedCashPoint[]
  totalInflow: number
  totalOutflow: number
  netTotal: number
  /** جمع ورودی برنامه‌ریزی‌شده درون افق — بدون کیف پول */
  scheduledInflow: number
  /** فاکتورهای باز بدون تاریخ سررسید — خارج از تقویم */
  unscheduledTotal: number
  unscheduledCount: number
  /** فاکتورهای باز با سررسید فراتر از افق */
  beyondHorizonTotal: number
  peakDay: { dateKey: string; label: string; inflow: number } | null
  narrative: string[]
}

const DAY_MS = 24 * 60 * 60 * 1000
export const EXPECTED_CASH_HORIZON_DAYS = 90

const BASE_WEIGHT: Record<'ISSUED' | 'SENT', number> = { ISSUED: 0.6, SENT: 0.8 }
const CHEQUE_WEIGHT: Record<'RECEIVED' | 'ISSUED', number> = { RECEIVED: 0.9, ISSUED: 1 }
const OVERDUE_DECAY = 0.85
const OVERDUE_FLOOR = 0.15
const MONTH_MS = 30 * DAY_MS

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

/** وزن وصول فاکتور — پایه بر اساس وضعیت + افت با ماه‌های تأخیر (محض) */
export function invoiceCollectionWeight(status: 'ISSUED' | 'SENT', dueMs: number | null, nowMs: number): number {
  let w = BASE_WEIGHT[status]
  if (dueMs !== null && dueMs < nowMs) {
    const monthsLate = Math.min(4, Math.floor((nowMs - dueMs) / MONTH_MS))
    w = Math.max(OVERDUE_FLOOR, w * Math.pow(OVERDUE_DECAY, monthsLate))
  }
  return Math.round(w * 100) / 100
}

/**
 * ساخت تقویم نقدی ۹۰ روزه.
 * walletBalance: موجودی شروع — خط تجمعی از آن آغاز می‌شود (پیش‌بینی مانده پایان افق).
 */
export function buildExpectedCash(
  invoices: ExpectedCashInvoiceInput[],
  cheques: ExpectedCashChequeInput[],
  now: Date,
  walletBalance = 0,
): ExpectedCash {
  const nowMs = now.getTime()
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const horizon = Math.max(1, Math.min(180, EXPECTED_CASH_HORIZON_DAYS))

  const buckets = Array.from({ length: horizon }, (_, i) => {
    const d = new Date(startOfToday + i * DAY_MS)
    return { dateKey: d.toISOString().slice(0, 10), label: dayLabel(d), inflow: 0, outflow: 0 }
  })

  let unscheduledTotal = 0
  let unscheduledCount = 0
  let beyondHorizonTotal = 0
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
    if (inv.dueMs === null) {
      unscheduledTotal += amount
      unscheduledCount += 1
      continue
    }
    const w = invoiceCollectionWeight(inv.status, inv.dueMs, nowMs)
    let offset = Math.round((inv.dueMs - startOfToday) / DAY_MS)
    if (offset < 0) offset = 0 // سررسیدگذشته → فوریت وصول امروز
    if (offset >= horizon) {
      beyondHorizonTotal += amount
      continue
    }
    addAt(offset, Math.round(amount * w), 0)
  }

  for (const ch of cheques) {
    const amount = Number.isFinite(ch.amount) && ch.amount > 0 ? ch.amount : 0
    if (amount <= 0) continue
    let offset = Math.round((ch.dueMs - startOfToday) / DAY_MS)
    if (offset < 0) offset = 0 // چک سررسیدگذشته در دست → تسویه فوری
    if (offset >= horizon) continue
    if (ch.direction === 'RECEIVED') addAt(offset, Math.round(amount * CHEQUE_WEIGHT.RECEIVED), 0)
    else addAt(offset, 0, Math.round(amount * CHEQUE_WEIGHT.ISSUED))
  }

  // خط تجمعی — از موجودی کیف پول شروع می‌شود
  let cumulative = walletBalance
  const points: ExpectedCashPoint[] = buckets.map((b, i) => {
    const net = b.inflow - b.outflow
    cumulative += net
    return {
      dayIndex: i,
      dateKey: b.dateKey,
      label: b.label,
      inflow: Math.round(b.inflow),
      outflow: Math.round(b.outflow),
      net: Math.round(net),
      cumulative: Math.round(cumulative),
    }
  })

  const netTotal = totalInflow - totalOutflow
  const peak = buckets.reduce<{ dateKey: string; label: string; inflow: number } | null>(
    (acc, b) => (b.inflow > 0 && (acc === null || b.inflow > acc.inflow) ? { dateKey: b.dateKey, label: b.label, inflow: Math.round(b.inflow) } : acc),
    null,
  )

  const narrative: string[] = []
  narrative.push(`ورودی نقدی مورد انتظار ${faNum(horizon)} روز آینده (وزن‌دار): ${faCompact(totalInflow)} تومان`)
  narrative.push(
    totalOutflow > 0
      ? `خروجی الزامی چک‌های پرداختنی در دست: ${faCompact(totalOutflow)} تومان`
      : 'چک پرداختنی در دستی در افق ۹۰ روزه ندارید — فشار خروجی نقدی صفر است',
  )
  const ending = walletBalance + netTotal
  narrative.push(
    ending >= 0
      ? `مانده پیش‌بینی پایان افق با موجودی ${faCompact(walletBalance)} تومانی: ${faCompact(ending)} تومان — وضعیت نقدینگی پایدار است`
      : `مانده پیش‌بینی پایان افق منفی است (${faCompact(ending)} تومان) — تسریع در وصول معوق‌ها یا تنظیم مجدد چک‌ها ضروری است`,
  )
  if (peak) narrative.push(`روز اوج ورودی: «${peak.label}» با ${faCompact(peak.inflow)} تومان — آماده‌سازی تسویه آن روز را از امروز شروع کنید`)
  if (unscheduledCount > 0) {
    narrative.push(`${faNum(unscheduledCount)} فاکتور باز بدون تاریخ سررسید به ارزش ${faCompact(unscheduledTotal)} تومان خارج از تقویم است — تعیین سررسید، دقت پیش‌بینی را بالا می‌برد`)
  }
  if (beyondHorizonTotal > 0) {
    narrative.push(`${faCompact(beyondHorizonTotal)} تومان فاکتور باز با سررسید فراتر از افق ۹۰ روزه — در برنامه‌ریزی بلندمدت لحاظ شود`)
  }

  return {
    horizonDays: horizon,
    points,
    totalInflow: Math.round(totalInflow),
    totalOutflow: Math.round(totalOutflow),
    netTotal: Math.round(netTotal),
    scheduledInflow: Math.round(totalInflow),
    unscheduledTotal: Math.round(unscheduledTotal),
    unscheduledCount,
    beyondHorizonTotal: Math.round(beyondHorizonTotal),
    peakDay: peak,
    narrative,
  }
}
