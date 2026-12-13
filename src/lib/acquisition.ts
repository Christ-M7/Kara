/*
  موتور فاصلهٔ جذب تا اولین پرداخت کارا (نسخه ۱۷.۰ — نسل دهم چارت هوشمند)
  «مشتری جدید چقدر طول می‌کشد تا اولین پرداخت را انجام دهد؟» — سنجهٔ واقعی
  اثربخشی فروش و آنبوردینگ:
    ورودی: هر مشتری با زمان ساخت و زمان اولین پرداخت (null = هنوز پرداخت نکرده).
    خروجی: نرخ فعال‌شدن + میانهٔ فاصله + توزیع ۶ سبد (تا ۳ / ۴-۷ / ۸-۱۴ /
    ۱۵-۳۰ / ۳۱-۹۰ / +۹۰ روز) + سهم فعال‌شدن در هفتهٔ اول.
  نمونهٔ نامعتبر (فاصلهٔ منفی — دادهٔ واردشده/دستی) از سبد و میانه کنار گذاشته
  می‌شود اما همچنان «فعال» شمرده می‌شود.
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type AcquisitionCustomerInput = { createdAtMs: number; firstPaidMs: number | null }

export type AcquisitionBucket = { key: string; label: string; count: number }

export type AcquisitionResult = {
  /** تعداد مشتریان جدید ورودی (ساخته‌شده در پنجره) */
  newCustomers: number
  /** تعداد کسانی که دست‌کم یک پرداخت ثبت کرده‌اند */
  activated: number
  /** درصد فعال‌شدن — round(activated ÷ newCustomers × ۱۰۰) */
  activationPct: number
  /** میانهٔ فاصلهٔ جذب تا اولین پرداخت (روز) — null اگر نمونهٔ معتبر نیست */
  medianDays: number | null
  buckets: AcquisitionBucket[]
  /** سهم فعال‌شدن‌ها در هفتهٔ اول (۰..۱۰۰) */
  fastSharePct: number
  narrative: string[]
}

const DAY_MS = 24 * 60 * 60 * 1000

const fa = (v: number) => v.toLocaleString('fa-IR')

export const ACQUISITION_BUCKETS: { key: string; label: string; min: number; max: number }[] = [
  { key: 'd0_3', label: 'تا ۳ روز', min: 0, max: 4 },
  { key: 'd4_7', label: '۴ تا ۷ روز', min: 4, max: 8 },
  { key: 'd8_14', label: '۸ تا ۱۴ روز', min: 8, max: 15 },
  { key: 'd15_30', label: '۱۵ تا ۳۰ روز', min: 15, max: 31 },
  { key: 'd31_90', label: '۳۱ تا ۹۰ روز', min: 31, max: 91 },
  { key: 'd90p', label: 'بیش از ۹۰ روز', min: 91, max: Number.MAX_SAFE_INTEGER },
]

function median(nums: number[]): number | null {
  if (nums.length === 0) return null
  const s = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2)
}

/**
 * تحلیل فاصلهٔ جذب تا اولین پرداخت.
 * بدون مشتری جدید ورودی → null (تحلیل بی‌معنا).
 */
export function buildAcquisitionLag(customers: AcquisitionCustomerInput[]): AcquisitionResult | null {
  const rows = customers.filter(
    (c) => Number.isFinite(c.createdAtMs) && c.createdAtMs > 0,
  )
  if (rows.length === 0) return null

  const newCustomers = rows.length
  const counts = new Map<string, number>(ACQUISITION_BUCKETS.map((b) => [b.key, 0]))
  const lags: number[] = []
  let activated = 0
  let fastCount = 0

  for (const c of rows) {
    if (c.firstPaidMs === null || !Number.isFinite(c.firstPaidMs)) continue
    activated += 1
    const lagDays = Math.floor((c.firstPaidMs - c.createdAtMs) / DAY_MS)
    // نمونهٔ نامعتبر — فاصلهٔ منفی (پرداخت پیش از ساخت رکورد) از توزیع کنار گذاشته می‌شود
    if (lagDays < 0) continue
    lags.push(lagDays)
    if (lagDays <= 7) fastCount += 1
    const bucket = ACQUISITION_BUCKETS.find((b) => lagDays >= b.min && lagDays < b.max)
    if (bucket) counts.set(bucket.key, (counts.get(bucket.key) ?? 0) + 1)
  }

  const activationPct = Math.round((activated / newCustomers) * 100)
  const medianDays = median(lags)
  const fastSharePct = activated > 0 ? Math.round((fastCount / activated) * 100) : 0

  const buckets = ACQUISITION_BUCKETS.map((b) => ({ key: b.key, label: b.label, count: counts.get(b.key) ?? 0 }))
  const biggest = buckets.reduce<AcquisitionBucket | null>(
    (acc, b) => (b.count > 0 && (acc === null || b.count > acc.count) ? b : acc),
    null,
  )

  const narrative: string[] = []
  narrative.push(
    `از ${fa(newCustomers)} مشتری جدید پنجره، ${fa(activated)} نفر (${fa(activationPct)}٪) دست‌کم یک پرداخت ثبت کرده‌اند.`,
  )
  narrative.push(
    medianDays !== null
      ? `میانهٔ فاصلهٔ جذب تا اولین پرداخت ${fa(medianDays)} روز است${
          biggest ? ` و پرشمارترین سبد «${biggest.label}» با ${fa(biggest.count)} مشتری است` : ''
        }.`
      : 'پرداخت معتبری برای سنجش فاصله ثبت نشده است.',
  )
  if (activated > 0) {
    narrative.push(
      fastSharePct >= 60
        ? `${fa(fastSharePct)}٪ فعال‌شدن‌ها در هفتهٔ اول رخ داده — فرایند فروش سریع است؛ همین ریتم را حفظ کنید.`
        : `${fa(fastSharePct)}٪ فعال‌شدن‌ها در هفتهٔ اول رخ داده — پیگیری زودهنگام و پیشفاکتور سریع، فعال‌شدن را جلو می‌اندازد.`,
    )
  }

  return { newCustomers, activated, activationPct, medianDays, buckets, fastSharePct, narrative }
}
