/*
  روند سرعت وصول کارا (نسخه ۱۴.۰) — موتور محض روند ماهانهٔ روزهای صدور تا پرداخت
  ورودی: برای هر ماه پنجره ۱۲ ماهه، جمع روزهای وصول نمونه‌ها و تعداد نمونه‌ها؛
  هر نمونه با کران ۱۲۰ روز — هم‌سو با میانگین موتور داده و توزیع سرعت (نسخه ۱۳.۰).
  خروجی: میانگین ماهانه، میانگین متحرک ۳ ماهه، جهت روند سه‌ماههٔ اخیر
  (بهبود = روزهای وصول کم شده)، بهترین/کندترین ماه و روایت فارسی قطعی.
  کاملاً قطعی و بدون شبکه — قابل تست در هارنس.
*/

export type VelocityPoint = { key: string; label: string; avgDays: number | null; samples: number; ma: number | null }

export type VelocityResult = {
  points: VelocityPoint[]
  /** جهت روند سه‌ماههٔ اخیر — بهبود یعنی روزهای وصول کم شده */
  trend: 'improving' | 'worsening' | 'stable'
  /** تغییر میانگین سه‌ماههٔ اخیر نسبت به سه‌ماههٔ قبل — مثبت یعنی کندتر شدن */
  deltaDays: number | null
  avgAll: number | null
  samples: number
  best: { label: string; avgDays: number } | null
  worst: { label: string; avgDays: number } | null
  narrative: string[]
}

const fa = (v: number) => v.toLocaleString('fa-IR')

// میانگین متحرک ساده با پنجره k — تا وقتی k نقطه پشت‌سرهم دارای داده باشند
function movingAverage(values: (number | null)[], k: number): (number | null)[] {
  return values.map((_, i) => {
    if (i + 1 < k) return null
    const window = values.slice(i + 1 - k, i + 1)
    if (window.some((v) => v === null)) return null
    const sum = window.reduce<number>((a, v) => a + (v as number), 0)
    return Math.round(sum / k)
  })
}

export function buildVelocity(
  months: { key: string; label: string }[],
  sumDays: number[],
  samples: number[],
): VelocityResult {
  // میانگین هر ماه — ماه بدون نمونه → null (شکاف خط روند)
  const points: VelocityPoint[] = months.map((m, i) => {
    const n = samples[i] ?? 0
    return {
      key: m.key,
      label: m.label,
      avgDays: n > 0 ? Math.round((sumDays[i] ?? 0) / n) : null,
      samples: n,
      ma: null,
    }
  })
  const ma = movingAverage(points.map((p) => p.avgDays), 3)
  points.forEach((p, i) => {
    p.ma = ma[i]
  })

  const withData = points.filter((p) => p.avgDays !== null)
  const avgAll =
    withData.length > 0 ? Math.round(withData.reduce((a, p) => a + (p.avgDays as number), 0) / withData.length) : null

  // روند سه‌ماههٔ اخیر در برابر سه‌ماههٔ قبل — فقط ماه‌های دارای نمونه
  const avgs = points.map((p) => p.avgDays)
  const tail = avgs.slice(-3).filter((v): v is number => v !== null)
  const head = avgs.slice(-6, -3).filter((v): v is number => v !== null)
  let trend: VelocityResult['trend'] = 'stable'
  let deltaDays: number | null = null
  if (tail.length > 0 && head.length > 0) {
    const tailAvg = tail.reduce((a, v) => a + v, 0) / tail.length
    const headAvg = head.reduce((a, v) => a + v, 0) / head.length
    deltaDays = Math.round(tailAvg - headAvg)
    // آستانه ۲ روز — زیر آن اختلاف معنادار نیست
    trend = deltaDays <= -2 ? 'improving' : deltaDays >= 2 ? 'worsening' : 'stable'
  }

  const ranked = [...withData].sort((a, b) => (a.avgDays as number) - (b.avgDays as number))
  const best =
    ranked.length > 0 ? { label: ranked[0].label, avgDays: ranked[0].avgDays as number } : null
  const worst =
    ranked.length > 0
      ? { label: ranked[ranked.length - 1].label, avgDays: ranked[ranked.length - 1].avgDays as number }
      : null
  const totalSamples = samples.reduce((a, b) => a + b, 0)

  // روایت قطعی فارسی — حداکثر ۳ جمله
  const narrative: string[] = []
  if (withData.length === 0) {
    narrative.push('هنوز پرداختی برای روند وصول ثبت نشده — با اولین پرداخت، روند ماهانه شکل می‌گیرد.')
  } else {
    if (trend === 'improving' && deltaDays !== null) {
      narrative.push(`سرعت وصول در سه‌ماههٔ اخیر ${fa(Math.abs(deltaDays))} روز بهتر شده — سیاست پیگیری جاری جواب می‌دهد.`)
    } else if (trend === 'worsening' && deltaDays !== null) {
      narrative.push(`سرعت وصول در سه‌ماههٔ اخیر ${fa(Math.abs(deltaDays))} روز کندتر شده — یادآوری گروهی و لینک پرداخت عمومی را فعال کنید.`)
    } else if (avgAll !== null) {
      narrative.push(`سرعت وصول پایدار است و به‌طور میانگین ${fa(avgAll)} روز طول می‌کشد.`)
    }
    if (best && worst && best.label !== worst.label && (worst.avgDays - best.avgDays) >= 5) {
      narrative.push(`سریع‌ترین ماه «${best.label}» با ${fa(best.avgDays)} روز و کندترین «${worst.label}» با ${fa(worst.avgDays)} روز بوده است.`)
    }
    if (avgAll !== null && avgAll > 45) {
      narrative.push('میانگین وصول بالای ۴۵ روز است — پیش‌پرداخت یا تخفیف تسویه زودهنگام چرخه نقدینگی را کوتاه می‌کند.')
    }
  }

  return {
    points,
    trend,
    deltaDays,
    avgAll,
    samples: totalSamples,
    best,
    worst,
    narrative: narrative.length > 0 ? narrative.slice(0, 3) : ['روند سرعت وصول در حال شکل‌گیری است.'],
  }
}
