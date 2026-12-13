/*
  موتور دورهٔ وصول مطالبات کارا — DSO + شاخص اثربخشی وصول (نسخهٔ ۱۹.۰ — نسل دوازدهم)
  دو سنجهٔ سطح سبد (مکمل سرعت وصول نسل ششم که سطح فاکتور است):
    DSO — ماندهٔ باز ÷ میانگین فروش روزانهٔ سه‌ماه اخیر: «چند روز فروش معوق در کیف است»
    CEI — اثربخشی وصول هر ماه = پرداخت ÷ (پرداخت + صادرشده) با روند سه‌ماهه
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type DsoPoint = {
  key: string
  label: string
  issued: number
  paid: number
  /** اثربخشی وصول ماه (درصد) — صادرشده+پرداخت صفر → null */
  ceiPct: number | null
}

export type DsoTrend = 'improving' | 'stable' | 'worsening'
export type DsoLevel = 'healthy' | 'watch' | 'critical'

export type DsoResult = {
  points: DsoPoint[]
  /** دورهٔ وصول مطالبات (روز) — بدون فروش معنادار سه‌ماهه → null */
  dsoDays: number | null
  /** میانگین CEI سه‌ماه آخر (درصد) */
  ceiLastQuarterPct: number
  /** میانگین CEI سه‌ماه قبل آن (درصد) */
  ceiPrevQuarterPct: number
  trend: DsoTrend
  level: DsoLevel
  narrative: string[]
}

const BAND_PCT = 2 // باند بی‌اثری روند CEI — کمتر از ±۲ واحد درصد = پایدار

/**
 * DSO و اثربخشی وصول — فروش سه‌ماههٔ معنادار لازم است؛ وگرنه DSO → null و سطح
 * بر روند CEI ساخته می‌شود؛ کامل بی‌داده → null.
 */
export function buildDso(
  months: { key: string; label: string; issuedTotal: number; paidTotal: number }[],
  openBalance: number,
): DsoResult | null {
  const active = months.filter((m) => m.paidTotal > 0 || m.issuedTotal > 0)
  if (active.length === 0) return null

  const points: DsoPoint[] = months.map((m) => ({
    key: m.key,
    label: m.label,
    issued: Math.max(0, Math.round(m.issuedTotal)),
    paid: Math.max(0, Math.round(m.paidTotal)),
    ceiPct: m.issuedTotal + m.paidTotal > 0 ? Math.round((m.paidTotal / (m.paidTotal + m.issuedTotal)) * 100) : null,
  }))

  // میانگین فروش روزانهٔ سه‌ماه اخیر — قرارداد: جمع سه‌ماه ÷ ۹۰ روز
  // ماه بی‌پرداخت یعنی فروش واقعاً صفر بوده و باید بماند.
  const last3 = points.slice(-3)
  const paid90 = last3.reduce((a, p) => a + p.paid, 0)
  const dsoDays = paid90 > 0 && openBalance >= 0 ? Math.round((openBalance / (paid90 / 90)) * 1) : null

  const qAvg = (q: DsoPoint[]) => {
    const vals = q.map((p) => p.ceiPct).filter((v): v is number => v !== null)
    return vals.length > 0 ? Math.round(vals.reduce((a, v) => a + v, 0) / vals.length) : 0
  }
  const prevQ = points.slice(-6, -3)
  const ceiLastQuarterPct = qAvg(last3)
  const ceiPrevQuarterPct = prevQ.length > 0 ? qAvg(prevQ) : ceiLastQuarterPct
  const delta = ceiLastQuarterPct - ceiPrevQuarterPct
  const trend: DsoTrend = delta > BAND_PCT ? 'improving' : delta < -BAND_PCT ? 'worsening' : 'stable'

  const level: DsoLevel =
    dsoDays === null
      ? trend === 'worsening'
        ? 'critical'
        : trend === 'improving'
          ? 'healthy'
          : 'watch'
      : dsoDays <= 30
        ? 'healthy'
        : dsoDays <= 60
          ? 'watch'
          : 'critical'

  const fa = (v: number) => Math.round(v).toLocaleString('fa-IR')
  const faC = (v: number) => new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)
  const narrative: string[] = []
  if (dsoDays !== null) {
    narrative.push(
      level === 'healthy'
        ? `دورهٔ وصول مطالبات ${fa(dsoDays)} روز است (${faC(openBalance)} ماندهٔ باز در برابر فروش روزانه) — سبد مطالبات سبک و چابک است.`
        : level === 'watch'
          ? `دورهٔ وصول مطالبات ${fa(dsoDays)} روز است — ${faC(openBalance)} تومان ماندهٔ باز معادل بیش از یک ماه فروش بسته مانده؛ پیگیری هدفمند سررسیدها لازم است.`
          : `دورهٔ وصول مطالبات ${fa(dsoDays)} روز است — بحرانی؛ ${faC(openBalance)} تومان سرمایهٔ شما در مطالبات قفل شده و با این فروش روزانه دیر بازمی‌گردد.`,
    )
  } else {
    narrative.push('فروش سه‌ماه اخیر برای محاسبهٔ DSO کافی نیست — با پرداخت‌های جدید سنجه ساخته می‌شود.')
  }
  narrative.push(
    trend === 'improving'
      ? `اثربخشی وصول از ${fa(ceiPrevQuarterPct)}٪ به ${fa(ceiLastQuarterPct)}٪ بهبود یافته — روند پیگیری درست جلو می‌رود.`
      : trend === 'worsening'
        ? `اثربخشی وصول از ${fa(ceiPrevQuarterPct)}٪ به ${fa(ceiLastQuarterPct)}٪ افت کرده — صدور سریع‌تر از وصول شده است.`
        : `اثربخشی وصول در باند پایدار است (${fa(ceiLastQuarterPct)}٪).`,
  )

  return { points, dsoDays, ceiLastQuarterPct, ceiPrevQuarterPct, trend, level, narrative }
}
