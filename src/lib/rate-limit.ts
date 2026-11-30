// محدودساز نرخ در حافظه فرایند — جایگزین Redis در اسکلت.
// در نسخه عملیاتی: شمارنده INCR با TTL روی Redis (قابل جابجایی بدون تغییر فراخوان).
type Bucket = number[]

const buckets = new Map<string, Bucket>()

export function rateLimit(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now()
  let arr = buckets.get(key)
  if (!arr) {
    arr = []
    buckets.set(key, arr)
  }
  while (arr.length > 0 && now - arr[0] > windowMs) arr.shift()
  if (arr.length >= limit) {
    return { allowed: false, retryAfterSec: Math.ceil((arr[0] + windowMs - now) / 1000) }
  }
  arr.push(now)
  // پاکسازی دوره‌ای سبک برای جلوگیری از رشد حافظه
  if (buckets.size > 10_000) {
    for (const [k, v] of buckets) {
      if (v.length === 0 || now - v[v.length - 1] > windowMs) buckets.delete(k)
    }
  }
  return { allowed: true, retryAfterSec: 0 }
}

export function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local'
}
