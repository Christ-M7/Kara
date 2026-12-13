/*
  موتور سودآوری مشتریان کارا (نسخهٔ ۱۹.۰ — نسل دوازدهم چارت هوشمند)
  تخصیص قطعی هزینهٔ پنجرهٔ ۱۲ ماهه به مشتریان بر پایهٔ سهم پرداخت:
    سود برآوردی هر مشتری = پرداخت مشتری − (سهم پرداخت × جمع هزینهٔ پنجره)
  تخصیص تناسبی، شفاف و تکرارپذیر است (بدون ردیابی هزینهٔ مستقیم — در MVP
  تنها مدل منصفانهٔ قابل‌دفاع). مشتری با سهم پرداخت زیر نسبت هزینهٔ کل، زیان‌ده است.
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type CustProfitRow = {
  name: string
  paidTotal: number
  /** سهم پرداخت از کل پنجره (درصد) */
  sharePct: number
  /** هزینهٔ تخصیص‌یافته تناسبی (تومان) */
  allocatedCost: number
  /** پرداخت − هزینهٔ تخصیص‌یافته (تومان — می‌تواند منفی باشد) */
  estProfit: number
  /** حاشیهٔ برآوردی هر مشتری (درصد — می‌تواند منفی باشد) */
  marginPct: number
}

export type CustProfitLevel = 'healthy' | 'watch' | 'critical'

export type CustProfitResult = {
  /** شش مشتری پرسود (نزولی سود) */
  rows: CustProfitRow[]
  /** مشتریان زیان‌ده مرتب بر بزرگی زیان — حداکثر پنج‌تن */
  lossMakers: CustProfitRow[]
  /** سهم درآمد مشتریان زیان‌ده از کل پنجره (درصد) */
  lossSharePct: number
  revenue12: number
  expense12: number
  /** حاشیهٔ وزن‌دار سازمان (درصد — می‌تواند منفی باشد) */
  weightedMarginPct: number
  level: CustProfitLevel
  narrative: string[]
}

/**
 * سودآوری مشتریان — حداقل دو مشتری پرداخت‌کننده و درآمد + هزینهٔ مثبت لازم است؛ وگرنه null.
 * هزینهٔ صفر پنجره → همه با حاشیهٔ کامل؛ سطح healthy.
 */
export function buildCustomerProfitability(
  customers: { name: string; paidTotal: number }[],
  expense12: number,
): CustProfitResult | null {
  const rowsIn = customers.filter((c) => c && c.name && Number.isFinite(c.paidTotal) && c.paidTotal > 0)
  if (rowsIn.length < 2) return null
  const revenue12 = rowsIn.reduce((a, c) => a + c.paidTotal, 0)
  if (revenue12 <= 0) return null
  const exp = Math.max(0, Number.isFinite(expense12) ? expense12 : 0)
  const marginPctOf = (profit: number, rev: number) => (rev > 0 ? Math.round((profit / rev) * 100) : 0)

  const all: CustProfitRow[] = rowsIn.map((c) => {
    const share = c.paidTotal / revenue12
    const allocatedCost = Math.round(exp * share)
    const estProfit = c.paidTotal - allocatedCost
    return {
      name: c.name,
      paidTotal: c.paidTotal,
      sharePct: Math.round(share * 100),
      allocatedCost,
      estProfit,
      marginPct: marginPctOf(estProfit, c.paidTotal),
    }
  })

  const profitRows = [...all].sort((a, b) => b.estProfit - a.estProfit).slice(0, 6)
  const lossMakers = all.filter((r) => r.estProfit < 0).sort((a, b) => a.estProfit - b.estProfit).slice(0, 5)
  const lossRevenue = lossMakers.reduce((a, r) => a + r.paidTotal, 0)
  const lossSharePct = Math.round((lossRevenue / revenue12) * 100)

  const weightedMarginPct = marginPctOf(revenue12 - exp, revenue12)
  const level: CustProfitLevel = weightedMarginPct >= 20 ? 'healthy' : weightedMarginPct >= 8 ? 'watch' : 'critical'

  const fa = (v: number) => Math.round(v).toLocaleString('fa-IR')
  const faC = (v: number) => new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)
  const narrative: string[] = []
  narrative.push(
    `حاشیهٔ وزن‌دار پنجره ${fa(weightedMarginPct)}٪ است — هزینهٔ ${faC(exp)} تومانی تناسبی میان ${fa(all.length)} مشتری پرداخت‌کننده تخصیص یافت.`,
  )
  narrative.push(
    profitRows.length > 0
      ? `پرسودترین مشتری «${profitRows[0].name}» با سود برآوردی ${faC(profitRows[0].estProfit)} تومان و حاشیهٔ ${fa(profitRows[0].marginPct)}٪ است.`
      : 'مشتری پرداخت‌کنندهٔ معناداری برای رتبه‌بندی سود نیست.',
  )
  narrative.push(
    lossMakers.length > 0
      ? `${fa(lossMakers.length)} مشتری با ${fa(lossSharePct)}٪ از درآمد، زیر بار هزینه‌اند — افزایش قیمت، کوچک‌سازی سرویس یا حذف هزینهٔ اختصاصی، این سبد را به سود می‌برد.`
      : 'هیچ مشتری زیان‌دهی یافت نشد — سبد مشتریان کاملاً هزینه‌پوشش است.',
  )

  return { rows: profitRows, lossMakers, lossSharePct, revenue12, expense12: exp, weightedMarginPct, level, narrative }
}
