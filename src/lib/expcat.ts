/*
  موتور روند دسته‌های هزینه کارا (نسخه ۱۷.۰ — نسل دهم چارت هوشمند)
  دو خروجی از یک ورودی:
    ۱) سری ماهانهٔ دسته‌های هزینه (پنج دستهٔ برتر + «سایر دسته‌ها») برای چارت انباشته
    ۲) کشف «جهش هزینه»: هر دسته که هزینهٔ ۳۰ روز اخیرش حداقل ۱.۶ برابر میانگین
       سه دورهٔ ۳۰ روزهٔ قبل باشد (با کف مبلغ برای حذف نویز) پرچم می‌خورد.
  کف‌ها به‌عنوان ثابت export شده‌اند تا هارنس و هشدارها قرارداد مشترک داشته باشند.
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

const DAY_MS = 24 * 60 * 60 * 1000

export const EXPENSE_BURST_RATIO = 1.6
export const EXPENSE_BURST_MIN_MEAN = 100_000
export const EXPENSE_BURST_MIN_AMOUNT = 500_000
/** پنجرهٔ جهش — ۳۰ روزه با ۳ دورهٔ مقایسهٔ قبل */
export const EXPENSE_BURST_WINDOW_DAYS = 30

export type ExpenseCatInputRow = { category: string; amount: number; spentMs: number }
export type ExpenseCatMonth = { key: string; label: string }

export type ExpenseCatPoint = { key: string; label: string; amount: number }

export type ExpenseCatSeries = {
  category: string
  label: string
  /** جمع کل دسته در پنجره */
  total: number
  points: ExpenseCatPoint[]
}

export type ExpenseBurst = {
  category: string
  label: string
  /** هزینهٔ ۳۰ روز اخیر دسته */
  lastAmount: number
  /** میانگین سه دورهٔ ۳۰ روزهٔ قبل */
  prevMean: number
  /** نسبت درصدی — round(last ÷ mean × ۱۰۰) */
  ratioPct: number
}

export type ExpenseCatTrendResult = {
  series: ExpenseCatSeries[]
  bursts: ExpenseBurst[]
  narrative: string[]
}

const fa = (v: number) => v.toLocaleString('fa-IR')
const faCompact = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

/**
 * کشف جهش هزینه — محض و مستقل از پنجرهٔ ماهانه.
 * هر دسته: last30 = جمع [now-30d, now] ؛ سه دورهٔ قبل به‌فاصلهٔ ۳۰ روزه.
 * واجد شرط: mean ≥ EXPENSE_BURST_MIN_MEAN و lastAmount ≥ EXPENSE_BURST_MIN_AMOUNT
 * و lastAmount ≥ mean × EXPENSE_BURST_RATIO.
 */
export function buildExpenseBursts(rows: ExpenseCatInputRow[], nowMs: number, faLabels?: Record<string, string>): ExpenseBurst[] {
  const win = EXPENSE_BURST_WINDOW_DAYS * DAY_MS
  const end = nowMs
  const boundaries = [end - win, end - 2 * win, end - 3 * win, end - 4 * win]
  const byCat = new Map<string, [number, number, number, number]>()
  for (const r of rows) {
    const amount = Number.isFinite(r.amount) && r.amount > 0 ? r.amount : 0
    if (amount <= 0 || r.spentMs > end || r.spentMs < boundaries[3]) continue
    const arr = byCat.get(r.category) ?? [0, 0, 0, 0]
    if (r.spentMs >= boundaries[0]) arr[0] += amount
    else if (r.spentMs >= boundaries[1]) arr[1] += amount
    else if (r.spentMs >= boundaries[2]) arr[2] += amount
    else arr[3] += amount
    byCat.set(r.category, arr)
  }

  const bursts: ExpenseBurst[] = []
  for (const [category, [last, w1, w2, w3]] of byCat) {
    if (last <= 0) continue
    const prevMean = (w1 + w2 + w3) / 3
    if (prevMean < EXPENSE_BURST_MIN_MEAN || last < EXPENSE_BURST_MIN_AMOUNT) continue
    if (last < prevMean * EXPENSE_BURST_RATIO) continue
    bursts.push({ category, label: faLabels?.[category] ?? category, lastAmount: Math.round(last), prevMean: Math.round(prevMean), ratioPct: Math.round((last / prevMean) * 100) })
  }
  return bursts.sort((a, b) => b.ratioPct - a.ratioPct).slice(0, 3)
}

/**
 * روند ماهانهٔ دسته‌های هزینه در پنجرهٔ ۱۲ ماهه — پنج دستهٔ برتر + «OTHERS».
 * بدون ردیف هزینه → null.
 */
export function buildExpenseCategoryTrend(
  rows: ExpenseCatInputRow[],
  months: ExpenseCatMonth[],
  faLabels: Record<string, string>,
  nowMs: number,
): ExpenseCatTrendResult | null {
  if (rows.length === 0 || months.length === 0) return null
  const keyIndex = new Map(months.map((m, i) => [m.key, i]))

  const catTotal = new Map<string, number>()
  const catByMonth = new Map<string, Map<number, number>>()
  for (const r of rows) {
    const amount = Number.isFinite(r.amount) && r.amount > 0 ? r.amount : 0
    if (amount <= 0) continue
    catTotal.set(r.category, (catTotal.get(r.category) ?? 0) + amount)
    const idx = keyIndex.get(new Date(r.spentMs).toISOString().slice(0, 7))
    if (idx === undefined) continue
    const mArr = catByMonth.get(r.category) ?? new Map<number, number>()
    mArr.set(idx, (mArr.get(idx) ?? 0) + amount)
    catByMonth.set(r.category, mArr)
  }

  if (catTotal.size === 0) return null

  // پنج دستهٔ برتر + بقیه در «OTHERS»
  const sorted = [...catTotal.entries()].sort((a, b) => b[1] - a[1])
  const topCats = sorted.slice(0, 5).map(([c]) => c)
  const otherCats = sorted.slice(5).map(([c]) => c)

  const series: ExpenseCatSeries[] = []
  for (const cat of topCats) {
    const mArr = catByMonth.get(cat) ?? new Map<number, number>()
    series.push({
      category: cat,
      label: faLabels[cat] ?? cat,
      total: catTotal.get(cat) ?? 0,
      points: months.map((m, i) => ({ key: m.key, label: m.label, amount: mArr.get(i) ?? 0 })),
    })
  }
  const otherTotal = otherCats.reduce((a, c) => a + (catTotal.get(c) ?? 0), 0)
  if (otherCats.length > 0 && otherTotal > 0) {
    series.push({
      category: 'OTHERS',
      label: 'سایر دسته‌ها',
      total: otherTotal,
      points: months.map((m, i) => ({
        key: m.key,
        label: m.label,
        amount: otherCats.reduce((a, c) => a + (catByMonth.get(c)?.get(i) ?? 0), 0),
      })),
    })
  }

  const bursts = buildExpenseBursts(rows, nowMs, faLabels)
  const narrative = [
    `هزینه‌ها به ${fa(series.length)} سری تقسیم شد؛ پرحجم‌ترین دسته «${series[0].label}» با ${faCompact(series[0].total)} تومان در پنجره است.`,
    'هر دسته به‌صورت انباشته رندر می‌شود — ارتفاع کل هر ماه = هزینهٔ همان ماه.',
  ]
  if (bursts.length > 0) {
    narrative.push(burstNarrative(bursts[0]))
  }

  return { series, bursts, narrative }
}

/** روایت جهش — برای کارت و اعلان */
export function burstNarrative(b: ExpenseBurst): string {
  return `هزینهٔ «${b.label}» در ۳۰ روز اخیر ${faCompact(b.lastAmount)} تومان است — ${fa(b.ratioPct)}٪ میانگین سه دورهٔ قبل (${faCompact(b.prevMean)} تومان).`
}
