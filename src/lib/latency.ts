/*
  توزیع سرعت وصول کارا (نسخه ۱۳.۰) — موتور محض سبدبندی روزهای صدور تا پرداخت
  ورودی: نمونه‌های روز وصول (paidAt − (issueDate ?? createdAt)) با کران ۱۲۰ روز
  هم‌سو با میانگین وصول موتور داده؛ خروجی سبد‌های ثابت + روایت فارسی.
  کاملاً قطعی و بدون شبکه — قابل تست در هارنس.
*/

export type LatencyBucket = { key: string; label: string; count: number }

export const LATENCY_BUCKETS: { key: string; label: string; min: number; max: number }[] = [
  { key: 'le7', label: '۰ تا ۷ روز', min: 0, max: 8 },
  { key: 'd8_14', label: '۸ تا ۱۴ روز', min: 8, max: 15 },
  { key: 'd15_30', label: '۱۵ تا ۳۰ روز', min: 15, max: 31 },
  { key: 'd31_60', label: '۳۱ تا ۶۰ روز', min: 31, max: 61 },
  { key: 'd61_90', label: '۶۱ تا ۹۰ روز', min: 61, max: 91 },
  { key: 'gt90', label: 'بیش از ۹۰ روز', min: 91, max: Number.POSITIVE_INFINITY },
]

const fa = (v: number) => v.toLocaleString('fa-IR')

// کلید سبد یک نمونه روز وصول — نمونه نامعتبر → null
export function latencyBucketKeyOf(days: number): string | null {
  if (!Number.isFinite(days) || days < 0) return null
  const b = LATENCY_BUCKETS.find((x) => days >= x.min && days < x.max)
  return b?.key ?? null
}

// ساخت خروجی نهایی از شمارنده‌ها — با حفظ ترتیب ثابت سبد‌ها
export function buildLatencyBuckets(counts: Map<string, number>): LatencyBucket[] {
  return LATENCY_BUCKETS.map((b) => ({ key: b.key, label: b.label, count: counts.get(b.key) ?? 0 }))
}

export function buildLatencyNarrative(buckets: LatencyBucket[], avgDays: number | null, samples: number): string {
  if (samples === 0) return 'هنوز پرداختی ثبت نشده — توزیع سرعت وصول با اولین پرداخت شکل می‌گیرد'
  const total = buckets.reduce((a, b) => a + b.count, 0)
  const fast = (buckets.find((b) => b.key === 'le7')?.count ?? 0) + (buckets.find((b) => b.key === 'd8_14')?.count ?? 0)
  const fastPct = total > 0 ? Math.round((fast / total) * 100) : 0
  const top = buckets.reduce((a, b) => (b.count > a.count ? b : a), buckets[0])
  const avgPart = avgDays !== null ? `میانگین وصول ${fa(avgDays)} روز است و ` : ''
  return `${avgPart}${fa(fastPct)}٪ پرداخت‌ها در ۱۴ روز اول بسته شده‌اند — پرشمارترین بازه «${top.label}» با ${fa(top.count)} پرداخت`
}
