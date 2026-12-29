/*
  فاز P2 (نسخهٔ ۴۶.۰) — موتور متریک تأخیر درون‌فرایندی
  ─────────────────────────────────────────────────────────
  هدف: پاسخ «آیا پلتفورم زیر بار کم می‌آورد؟» از ادعا به اندازه‌گیری برسد.
  پیش از این تنها پایش، آمار کش و سلامت زمان‌بند بود؛ هیچ سنجه‌ای از تأخیر واقعی
  مسیرهای API (صدک p50/p95/p99)، نرخ خطا و کندترین درخواست‌های اخیر وجود نداشت.
  اکنون هر درخواستی که از handle() مرکزی می‌گذرد با هزینهٔ ثابت و ناچیز (حدود
  یک‌دوجین عملیات حافظه) ثبت می‌شود و از /api/health قابل پایش است.

  طراحی:
  - حلقهٔ کران‌دار (Ring Buffer) با آرایهٔ پیش‌تخصیص و نشانگر چرخشی — هر ثبت
    O(1) با صفر تخصیص؛ هیچ آرایه‌ای بی‌کران رشد نمی‌کند (نشتی حافظه ممنوع).
  - تفکیک «خانوادهٔ مسیر» (dashboard، invoices:list، reports:charts، …) با سقف
    ۶۴ خانواده — خانوادهٔ جدید پس از سقف، جایگزین کم‌ترافیک‌ترین می‌شود.
  - صدک‌ها فقط هنگام snapshot (فراخوان سلامت، هر چند ثانیه) محاسبه می‌شوند —
    هزینهٔ مرتب‌سازی روی مسیر درخواست کاربر صفر است.
  - نگهداری روی globalThis مثل cache.ts و lock.ts — بین باندل‌های جدا Turbopack
    مشترک است (دو نمونه = دو شمارش ناقص، درس مستند فاز ۷/۸).
  - قطعی و بدون شبکه — بدون فکتوری تزریق‌پذیر هم کاملاً تست‌پذیر است چون
    recordRequest/snapshot خالص‌اند؛ هارنس می‌تواند مستقیم فراخوانی کند.
  - در نسخهٔ چندنودی عملیاتی: این قرارداد پشت Prometheus/OTel جابجا می‌شود.
*/

export type FamilyStat = {
  family: string
  requests: number
  errors: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  avgMs: number
  maxMs: number
  lastMs: number
}

export type SlowEntry = { family: string; ms: number; at: string }

export type MetricsSnapshot = {
  startedAt: string
  uptimeSec: number
  global: FamilyStat
  families: FamilyStat[] // مرتب بر تعداد درخواست — سقف ۲۴ در خروجی
  slowest: SlowEntry[] // کندترین درخواست‌های اخیر — سقف ۱۰
  familiesTracked: number
}

// ─── حلقهٔ کران‌دار تأخیر ───
class LatencyRing {
  private buf: Float64Array
  private head = 0
  private len = 0

  constructor(cap: number) {
    this.buf = new Float64Array(cap)
  }

  push(v: number): void {
    this.buf[this.head] = v
    this.head = (this.head + 1) % this.buf.length
    this.len = Math.min(this.len + 1, this.buf.length)
  }

  // نسخهٔ مرتب‌شدهٔ محتوای حلقه — فقط برای snapshot
  sorted(): number[] {
    const out: number[] = new Array(this.len)
    const start = (this.head - this.len + this.buf.length) % this.buf.length
    for (let i = 0; i < this.len; i++) out[i] = this.buf[(start + i) % this.buf.length]
    out.sort((a, b) => a - b)
    return out
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
  return sorted[idx]
}

type FamilyEntry = {
  requests: number
  errors: number
  ring: LatencyRing
  sumMs: number
  maxMs: number
  lastMs: number
}

type MetricsStore = {
  startedAtMs: number
  global: FamilyEntry
  families: Map<string, FamilyEntry>
  slowest: SlowEntry[]
}

const GLOBAL_RING_CAP = 4096 // پنجرهٔ تأخیر سراسری — ~چند دقیقه ترافیک اوج
const FAMILY_RING_CAP = 256 // پنجرهٔ تأخیر هر خانواده
const FAMILY_MAX = 64 // سقف خانواده‌های ردیابی‌شده
const SLOWEST_MAX = 20 // نگهداری کندترین‌ها (خروجی ۱۰تایی)

function newEntry(): FamilyEntry {
  return { requests: 0, errors: 0, ring: new LatencyRing(FAMILY_RING_CAP), sumMs: 0, maxMs: 0, lastMs: 0 }
}

const g = globalThis as { __karaMetrics?: MetricsStore }
const store: MetricsStore = g.__karaMetrics ?? {
  startedAtMs: Date.now(),
  global: newEntry(),
  families: new Map(),
  slowest: [],
}
g.__karaMetrics = store

function statOf(e: FamilyEntry, family: string): FamilyStat {
  const sorted = e.ring.sorted()
  return {
    family,
    requests: e.requests,
    errors: e.errors,
    p50Ms: Math.round(percentile(sorted, 50) * 10) / 10,
    p95Ms: Math.round(percentile(sorted, 95) * 10) / 10,
    p99Ms: Math.round(percentile(sorted, 99) * 10) / 10,
    avgMs: e.requests > 0 ? Math.round((e.sumMs / e.requests) * 10) / 10 : 0,
    maxMs: Math.round(e.maxMs * 10) / 10,
    lastMs: Math.round(e.lastMs * 10) / 10,
  }
}

/**
 * ثبت یک درخواست تکمیل‌شده — از handle() مرکزی در finally فراخوانی می‌شود.
 * ms: مدت اجرای هندلر (تا پاسخ آماده شود) — ok: پاسخ بدون ApiError بود؟
 */
export function recordRequest(family: string, ms: number, ok: boolean): void {
  const t = Date.now()

  // سراسری
  const gl = store.global
  gl.requests++
  if (!ok) gl.errors++
  gl.ring.push(ms)
  gl.sumMs += ms
  if (ms > gl.maxMs) gl.maxMs = ms
  gl.lastMs = ms

  // خانواده — با سقف LRU ساده: خانوادهٔ جدید پس از سقف، جایگزین کم‌ترافیک‌ترین
  let f = store.families.get(family)
  if (!f) {
    if (store.families.size >= FAMILY_MAX) {
      let minKey: string | null = null
      let minReq = Infinity
      for (const [k, v] of store.families) {
        if (v.requests < minReq) {
          minReq = v.requests
          minKey = k
        }
      }
      if (minKey) store.families.delete(minKey)
    }
    f = newEntry()
    store.families.set(family, f)
  }
  f.requests++
  if (!ok) f.errors++
  f.ring.push(ms)
  f.sumMs += ms
  if (ms > f.maxMs) f.maxMs = ms
  f.lastMs = ms

  // کندترین‌ها — نگهداری نزولی کران‌دار
  const entry: SlowEntry = { family, ms: Math.round(ms * 10) / 10, at: new Date(t).toISOString() }
  if (store.slowest.length === 0 || store.slowest[store.slowest.length - 1].ms >= ms) {
    if (store.slowest.length < SLOWEST_MAX) store.slowest.push(entry)
  } else {
    store.slowest.push(entry)
    store.slowest.sort((a, b) => b.ms - a.ms)
    store.slowest.length = Math.min(store.slowest.length, SLOWEST_MAX)
  }
}

/** عکس کامل متریک‌ها برای /api/health — خانواده‌ها مرتب بر ترافیک، سقف ۲۴ */
export function metricsSnapshot(): MetricsSnapshot {
  const families = [...store.families.entries()]
    .map(([family, e]) => statOf(e, family))
    .sort((a, b) => b.requests - a.requests)
    .slice(0, 24)
  return {
    startedAt: new Date(store.startedAtMs).toISOString(),
    uptimeSec: Math.floor((Date.now() - store.startedAtMs) / 1000),
    global: statOf(store.global, 'global'),
    families,
    slowest: store.slowest.slice(0, 10),
    familiesTracked: store.families.size,
  }
}
