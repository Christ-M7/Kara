/*
  موتور پایداری درآمد کارا (نسخهٔ ۲۰.۰ — نسل سیزدهم چارت هوشمند)
  پاسخ به پرسش قطعی: «درآمد سازمان چقدر قابل اتکا و تکرارپذیر است؟»
  مکمل پیش‌بینی اجتماع (نسل پنجم — چه چیزی می‌آید) و تجزیه رشد (نسل هشتم —
  رشد از کجا): این موتور کیفیت پایهٔ درآمد را می‌سنجد — نوسان، پیوستگی و کف.
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type StabilityPoint = { key: string; label: string; paidTotal: number }

export type StabilityLevel = 'stable' | 'seasonal' | 'erratic'

export type StabilityResult = {
  points: StabilityPoint[]
  /** میانگین پرداخت ماهانه پنجره (شامل ماه‌های صفر — پیوستگی بخشی از سنجه است) */
  mean: number
  /** ضریب تغییرات (درصد) — میانگین صفر → null */
  cvPct: number | null
  /** تعداد ماه بی‌پرداخت پنجره */
  zeroMonths: number
  /** طولانی‌ترین رشتهٔ ماه‌های پیوسته دارای پرداخت */
  longestStreak: number
  labelMinMonth: string
  minMonthTotal: number
  /** کف ماه ضعیف بر میانگین (درصد) — میانگین صفر → null */
  floorSharePct: number | null
  /** نمرهٔ پایداری ۰..۱۰۰ */
  score: number
  level: StabilityLevel
  narrative: string[]
}

/**
 * پایداری درآمد — حداقل یک ماه دارای پرداخت لازم است؛ وگرنه null.
 * نمرهٔ ترکیبی چهار مؤلفه: نوسان ۴۰ + پیوستگی ۲۴ + رشتهٔ فعال ۲۴ + کف ماه ضعیف ۱۲.
 */
export function buildRevenueStability(
  months: { key: string; label: string; paidTotal: number }[],
): StabilityResult | null {
  const clean = months.filter((m) => Number.isFinite(m.paidTotal) && m.paidTotal >= 0)
  if (clean.length === 0 || clean.every((m) => m.paidTotal <= 0)) return null

  const points: StabilityPoint[] = clean.map((m) => ({ key: m.key, label: m.label, paidTotal: Math.round(m.paidTotal) }))
  const n = points.length
  const mean = points.reduce((a, p) => a + p.paidTotal, 0) / n

  // ضریب تغییرات — انحراف معیار جامعه بر میانگین
  let variance = 0
  for (const p of points) variance += (p.paidTotal - mean) * (p.paidTotal - mean)
  const std = Math.sqrt(variance / n)
  const cvPct = mean > 0 ? Math.round((std / mean) * 100) : null

  const zeroMonths = points.filter((p) => p.paidTotal <= 0).length

  // طولانی‌ترین رشتهٔ ماه‌های دارای پرداخت
  let longestStreak = 0
  let run = 0
  for (const p of points) {
    if (p.paidTotal > 0) {
      run += 1
      if (run > longestStreak) longestStreak = run
    } else {
      run = 0
    }
  }

  // کف ماه ضعیف — کمترین ماه پنجره بر میانگین
  const minPoint = points.reduce((a, p) => (p.paidTotal < a.paidTotal ? p : a), points[0])
  const floorSharePct = mean > 0 ? Math.round((minPoint.paidTotal / mean) * 100) : null

  // نمرهٔ ترکیبی — هر مؤلفه قطعی و باند‌دار
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
  const volScore = cvPct === null ? 40 : Math.round(clamp01((120 - cvPct) / (120 - 20)) * 40)
  const contScore = Math.max(0, 24 - zeroMonths * 8)
  const streakScore = Math.round(clamp01(longestStreak / n) * 24)
  const floorScore = floorSharePct === null ? 0 : Math.round(clamp01(floorSharePct / 50) * 12)
  const score = Math.max(0, Math.min(100, volScore + contScore + streakScore + floorScore))

  const level: StabilityLevel = score >= 75 ? 'stable' : score >= 50 ? 'seasonal' : 'erratic'

  const fa = (v: number) => Math.round(v).toLocaleString('fa-IR')
  const faC = (v: number) => new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)
  const narrative: string[] = []
  narrative.push(
    level === 'stable'
      ? `درآمد در پنجرهٔ ${fa(n)} ماه پایدار است (نمرهٔ ${fa(score)} از ۱۰۰) — پایهٔ قابل اتکا برای برنامه‌ریزی هزینه و رشد.`
      : level === 'seasonal'
        ? `درآمد الگوی فصلی دارد (نمرهٔ ${fa(score)} از ۱۰۰) — نوسان طبیعی است؛ ذخیرهٔ نقدی ماه‌های خوش برای ماه‌های ضعیف بسازید.`
        : `درآمد بی‌ثبات است (نمرهٔ ${fa(score)} از ۱۰۰) — تکیه بر قراردادهای تکراری و اشتراک، پایهٔ درآمد را می‌تکانده و پایدار می‌کند.`,
  )
  narrative.push(
    `${fa(zeroMonths)} ماه بی‌پرداخت و طولانی‌ترین رشتهٔ فعال ${fa(longestStreak)} ماه است${cvPct !== null ? `؛ ضریب تغییرات ${fa(cvPct)}٪` : ''} — کف ماه ضعیف «${minPoint.label}» با ${faC(minPoint.paidTotal)} تومان.`,
  )
  if (zeroMonths > 0) {
    narrative.push('ماه‌های بی‌پرداخت زنگ خطر پیوستگی فروش‌اند — فاکتور تکراری و برنامهٔ نگهداشت مشتری، خالی‌ماندن ماه را کم می‌کند.')
  }

  return {
    points,
    mean: Math.round(mean),
    cvPct,
    zeroMonths,
    longestStreak,
    labelMinMonth: minPoint.label,
    minMonthTotal: Math.round(minPoint.paidTotal),
    floorSharePct,
    score,
    level,
    narrative,
  }
}
