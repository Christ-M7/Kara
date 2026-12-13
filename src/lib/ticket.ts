/*
  موتور آناتومی فاکتور کارا (نسخهٔ ۱۹.۰ — نسل دوازدهم چارت هوشمند)
  پاسخ به سه پرسش قطعی دربارهٔ «اندازهٔ فروش»:
    ۱) میانگین و میانهٔ مبلغ فاکتورهای پرداخت‌شدهٔ پنجرهٔ ۱۲ ماهه
    ۲) سهم درآمد از فاکتورهای «بزرگ» (≥ میانه) در برابر «کوچک»
    ۳) تجزیهٔ قطعی تغییر درآمد سه‌ماه آخر به سه‌ماه اول پنجره:
       اثر تعداد (Δcount × میانگین مبنا) + اثر قیمت (تعداد جدید × Δمیانگین) — جمع دقیق Δ
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type TicketPoint = {
  key: string
  label: string
  count: number
  total: number
  /** میانگین مبلغ فاکتور پرداخت‌شدهٔ ماه — بدون پرداخت ماه → null */
  avgTicket: number | null
}

export type TicketLevel = 'rising' | 'stable' | 'falling'

export type TicketAnatomy = {
  points: TicketPoint[]
  /** میانهٔ مبلغ فاکتورهای پرداخت‌شدهٔ پنجره — کمتر از ۴ نمونه → null */
  medianTicket: number | null
  /** سهم درآمد فاکتورهای ≥ میانه (درصد) — بدون میانه → null */
  largeSharePct: number | null
  /** میانگین مبلغ فاکتور سه‌ماه اول پنجره */
  avgFirstQuarter: number
  /** میانگین مبلغ فاکتور سه‌ماه آخر پنجره */
  avgLastQuarter: number
  /** اثر تعداد — Δتعداد × میانگین مبنا (تومان) */
  countEffect: number
  /** اثر قیمت/اندازه — تعداد دورهٔ جدید × Δمیانگین (تومان) */
  priceEffect: number
  /** جمع دقیق دو اثر = Δدرآمد سه‌ماه آخر − سه‌ماه اول */
  deltaTotal: number
  /** تعداد نمونهٔ پرداخت‌شدهٔ پنجره */
  samples: number
  level: TicketLevel
  narrative: string[]
}

// میانهٔ قطعی — قرارداد همان advisor.ts
function median(xs: number[]): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 0 ? Math.round((s[mid - 1] + s[mid]) / 2) : s[mid]
}

/**
 * آناتومی فاکتور — حداقل یک ماه با پرداخت معنادار لازم است؛ وگرنه null.
 * میانگین‌ها فقط از ماه‌های دارای پرداخت محاسبه می‌شوند (ماه صفر هرگز میانگین را صفر نمی‌کند).
 */
export function buildTicketAnatomy(
  months: { key: string; label: string; paidCount: number; paidTotal: number }[],
  samples: number[],
): TicketAnatomy | null {
  const active = months.filter((m) => m.paidCount > 0 && m.paidTotal > 0)
  if (active.length === 0) return null

  const points: TicketPoint[] = months.map((m) => ({
    key: m.key,
    label: m.label,
    count: Math.max(0, Math.round(m.paidCount)),
    total: Math.max(0, Math.round(m.paidTotal)),
    avgTicket: m.paidCount > 0 && m.paidTotal > 0 ? Math.round(m.paidTotal / m.paidCount) : null,
  }))

  const cleanSamples = samples.filter((v) => Number.isFinite(v) && v > 0)
  const hasMedian = cleanSamples.length >= 4
  const medianTicket = hasMedian ? median(cleanSamples) : null
  const sampleSum = cleanSamples.reduce((a, v) => a + v, 0)
  const largeSharePct = hasMedian ? Math.round((cleanSamples.filter((v) => v >= medianTicket!).reduce((a, v) => a + v, 0) / sampleSum) * 100) : null

  // سه‌ماه اول و آخر پنجره — فقط ماه‌های دارای پرداخت؛ بدون پرداخت در یک سمت → تجزیه null-مانند صفر
  const firstQ = points.slice(0, 3).filter((p) => p.avgTicket !== null)
  const lastQ = points.slice(-3).filter((p) => p.avgTicket !== null)
  const qAvg = (q: TicketPoint[]): { count: number; total: number; avg: number } => {
    const count = q.reduce((a, p) => a + p.count, 0)
    const total = q.reduce((a, p) => a + p.total, 0)
    return { count, total, avg: count > 0 ? total / count : 0 }
  }
  const f = qAvg(firstQ)
  const l = qAvg(lastQ)
  // تجزیهٔ دقیق: Δrev = Δcount×avgF + countL×Δavg  (هویت جبری — جمع دو اثر همیشه برابر Δ است)
  const countEffect = Math.round((l.count - f.count) * f.avg)
  const priceEffect = Math.round(l.count * (l.avg - f.avg))
  const deltaTotal = Math.round(l.total - f.total)
  const avgFirstQuarter = Math.round(f.avg)
  const avgLastQuarter = Math.round(l.avg)

  const avgDeltaPct = f.avg > 0 ? ((l.avg - f.avg) / f.avg) * 100 : 0
  const level: TicketLevel = avgDeltaPct > 10 ? 'rising' : avgDeltaPct < -10 ? 'falling' : 'stable'

  const fa = (v: number) => Math.round(v).toLocaleString('fa-IR')
  const faC = (v: number) => new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)
  const narrative: string[] = []
  narrative.push(
    level === 'rising'
      ? `میانگین مبلغ فاکتور از ${faC(avgFirstQuarter)} به ${faC(avgLastQuarter)} تومان رفته است (${fa(Math.abs(Math.round(avgDeltaPct)))}٪ رشد) — فروش ارزش‌محور در جریان است.`
      : level === 'falling'
        ? `میانگین مبلغ فاکتور از ${faC(avgFirstQuarter)} به ${faC(avgLastQuarter)} تومان افتاده است (${fa(Math.abs(Math.round(avgDeltaPct)))}٪ کاهش) — فروش حجم‌محور شده؛ قیمت‌گذاری را بازبینی کنید.`
        : `میانگین مبلغ فاکتور در باند پایدار مانده است (${faC(avgLastQuarter)} تومان) — ساختار فروش ثابت است.`,
  )
  if (medianTicket !== null && largeSharePct !== null) {
    narrative.push(
      `میانهٔ فاکتور ${faC(medianTicket)} تومان است و ${fa(largeSharePct)}٪ درآمد از فاکتورهای بزرگ‌تر از میانه می‌آید — تمرکز بر همین سبد، اهرم درآمد است.`,
    )
  }
  const effectPart =
    deltaTotal >= 0
      ? `رشد ${faC(deltaTotal)} تومانی سه‌ماه آخر: ${faC(countEffect)} از تعداد بیشتر و ${faC(priceEffect)} از اندازهٔ بزرگ‌تر فاکتورها.`
      : `افت ${faC(Math.abs(deltaTotal))} تومانی سه‌ماه آخر: ${faC(countEffect)} از تغییر تعداد و ${faC(priceEffect)} از تغییر اندازهٔ فاکتورها.`
  narrative.push(effectPart)

  return { points, medianTicket, largeSharePct, avgFirstQuarter, avgLastQuarter, countEffect, priceEffect, deltaTotal, samples: cleanSamples.length, level, narrative }
}
