/*
  موتور نظم پرداخت کارا (نسخهٔ ۲۰.۰ — نسل سیزدهم چارت هوشمند)
  پاسخ به پرسش قطعی: «مشتریان چقدر به سررسید توافق‌شده پایبندند؟»
  مکمل سرعت وصول (نسل ششم — فاصلهٔ صدور تا پرداخت): این موتور فاصلهٔ
  «سررسید تا پرداخت» را می‌سنجد — پرداخت پیش یا در روز سررسید = به‌موقع.
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type PunctualityPoint = {
  key: string
  label: string
  /** تعداد فاکتور پرداخت‌شدهٔ دارای سررسید در ماه */
  count: number
  /** تعداد پرداخت به‌موقع (تا روز سررسید) */
  onTimeCount: number
  /** درصد به‌موقع ماه — بدون نمونهٔ ماه → null */
  onTimePct: number | null
  /** میانگین روز دیرکرد ماه — بدون دیرکرد ماه → null */
  avgLateDays: number | null
}

export type PunctualityBucketKey = 'onTime' | 'd1_7' | 'd8_30' | 'd31_90' | 'd90plus'

export type PunctualityBucket = {
  key: PunctualityBucketKey
  label: string
  count: number
}

export type PunctualityRow = {
  name: string
  /** تعداد فاکتور پرداخت‌شدهٔ دارای سررسید مشتری */
  count: number
  /** میانگین روز دیرکرد مشتری — فقط دیرکردها میانگین نمی‌شوند؛ همهٔ نمونه‌ها */
  avgLateDays: number
  /** سهم فاکتورهای دیرکرد مشتری (درصد) */
  lateSharePct: number
}

export type PunctualityLevel = 'healthy' | 'watch' | 'critical'

export type PunctualityResult = {
  points: PunctualityPoint[]
  buckets: PunctualityBucket[]
  /** سهم کل پرداخت‌های به‌موقع (درصد) */
  onTimeSharePct: number
  /** میانگین روز دیرکرد کل دیرکردها — بدون دیرکرد → null */
  avgLateDays: number | null
  /** بدترین سه پرداخت‌کننده — حداقل ۲ نمونه برای هر مشتری */
  worstCustomers: PunctualityRow[]
  samples: number
  level: PunctualityLevel
  narrative: string[]
}

export const PUNCTUALITY_BUCKETS_FA: Record<PunctualityBucketKey, string> = {
  onTime: 'به‌موقع',
  d1_7: '۱ تا ۷ روز دیر',
  d8_30: '۸ تا ۳۰ روز دیر',
  d31_90: '۳۱ تا ۹۰ روز دیر',
  d90plus: 'بیش از ۹۰ روز دیر',
}

/** کلید سبد دیرکرد — روز دیرکرد نامنفی ورودی (پرداخت پیش از سررسید = صفر) */
export function punctualityBucketKeyOf(daysLate: number): PunctualityBucketKey | null {
  if (!Number.isFinite(daysLate) || daysLate < 0) return null
  if (daysLate === 0) return 'onTime'
  if (daysLate <= 7) return 'd1_7'
  if (daysLate <= 30) return 'd8_30'
  if (daysLate <= 90) return 'd31_90'
  return 'd90plus'
}

const clampLate = (v: number) => (Number.isFinite(v) && v > 0 ? Math.min(Math.round(v), 3650) : 0)

/**
 * نظم پرداخت نسبت به سررسید — حداقل یک فاکتور پرداخت‌شدهٔ دارای سررسید لازم است؛ وگرنه null.
 * روز دیرکرد = پرداخت − سررسید (روند به پایین صفر می‌شود — پرداخت زودهنگام به‌موقع است).
 */
export function buildPaymentPunctuality(
  samples: { monthIdx: number; daysLate: number; customerName: string }[],
  months: { key: string; label: string }[],
): PunctualityResult | null {
  const clean = samples.filter(
    (s) => Number.isFinite(s.monthIdx) && s.monthIdx >= 0 && s.monthIdx < months.length && typeof s.customerName === 'string' && s.customerName.trim() !== '',
  )
  if (clean.length === 0) return null

  // انباشت ماهانه
  const monthCount = new Array(months.length).fill(0) as number[]
  const monthOnTime = new Array(months.length).fill(0) as number[]
  const monthLateSum = new Array(months.length).fill(0) as number[]
  const monthLateCnt = new Array(months.length).fill(0) as number[]
  // انباشت مشتری
  const byCustomer = new Map<string, { count: number; lateCount: number; lateSum: number }>()
  // انباشت سبد
  const bucketCnt = new Map<PunctualityBucketKey, number>()

  let onTimeTotal = 0
  let lateSumAll = 0
  let lateCntAll = 0

  for (const s of clean) {
    const late = clampLate(s.daysLate)
    const i = Math.floor(s.monthIdx)
    monthCount[i] += 1
    if (late === 0) {
      monthOnTime[i] += 1
      onTimeTotal += 1
    } else {
      monthLateSum[i] += late
      monthLateCnt[i] += 1
      lateSumAll += late
      lateCntAll += 1
    }
    const row = byCustomer.get(s.customerName) ?? { count: 0, lateCount: 0, lateSum: 0 }
    row.count += 1
    if (late > 0) {
      row.lateCount += 1
      row.lateSum += late
    }
    byCustomer.set(s.customerName, row)
    const bk = punctualityBucketKeyOf(late)
    if (bk) bucketCnt.set(bk, (bucketCnt.get(bk) ?? 0) + 1)
  }

  const points: PunctualityPoint[] = months.map((m, i) => ({
    key: m.key,
    label: m.label,
    count: monthCount[i],
    onTimeCount: monthOnTime[i],
    onTimePct: monthCount[i] > 0 ? Math.round((monthOnTime[i] / monthCount[i]) * 100) : null,
    avgLateDays: monthLateCnt[i] > 0 ? Math.round(monthLateSum[i] / monthLateCnt[i]) : null,
  }))

  const buckets: PunctualityBucket[] = (Object.keys(PUNCTUALITY_BUCKETS_FA) as PunctualityBucketKey[]).map((k) => ({
    key: k,
    label: PUNCTUALITY_BUCKETS_FA[k],
    count: bucketCnt.get(k) ?? 0,
  }))

  const onTimeSharePct = Math.round((onTimeTotal / clean.length) * 100)
  const avgLateDays = lateCntAll > 0 ? Math.round(lateSumAll / lateCntAll) : null

  // بدترین پرداخت‌کننده‌ها — حداقل ۲ فاکتور برای میانگین معنادار
  const worstCustomers: PunctualityRow[] = [...byCustomer.entries()]
    .filter(([, r]) => r.count >= 2)
    .map(([name, r]) => ({
      name,
      count: r.count,
      avgLateDays: Math.round(r.lateSum / r.count),
      lateSharePct: Math.round((r.lateCount / r.count) * 100),
    }))
    .sort((a, b) => b.avgLateDays - a.avgLateDays)
    .slice(0, 3)

  const level: PunctualityLevel = onTimeSharePct >= 85 ? 'healthy' : onTimeSharePct >= 65 ? 'watch' : 'critical'

  const fa = (v: number) => Math.round(v).toLocaleString('fa-IR')
  const narrative: string[] = []
  narrative.push(
    level === 'healthy'
      ? `${fa(onTimeSharePct)}٪ پرداخت‌های دارای سررسید به‌موقع بسته شده‌اند — چرخهٔ تعهد و پرداخت سالم است.`
      : level === 'watch'
        ? `${fa(onTimeSharePct)}٪ پرداخت‌ها به‌موقع است — نشت دیرکرد در سبد دیده می‌شود؛ یادآوری پیش از سررسید را فعال کنید.`
        : `فقط ${fa(onTimeSharePct)}٪ پرداخت‌ها به‌موقع است — دیرکرد مزمن جریان نقد را می‌بُرد؛ پیش‌پرداخت و لینک پرداخت توصیه می‌شود.`,
  )
  narrative.push(
    avgLateDays !== null
      ? `میانگین دیرکرد دیرکردها ${fa(avgLateDays)} روز است و بیشترین انباشت در سبد «${buckets.slice(1).sort((a, b) => b.count - a.count)[0]?.label ?? '—'}» قرار دارد.`
      : 'هیچ دیرکردی در پنجره ثبت نشده است — همهٔ پرداخت‌ها تا روز سررسید بسته شده‌اند.',
  )
  if (worstCustomers.length > 0) {
    const w = worstCustomers[0]
    narrative.push(`کندترین پرداخت‌کننده: «${w.name}» با میانگین ${fa(w.avgLateDays)} روز و ${fa(w.lateSharePct)}٪ دیرکرد در ${fa(w.count)} فاکتور.`)
  }

  return { points, buckets, onTimeSharePct, avgLateDays, worstCustomers, samples: clean.length, level, narrative }
}
