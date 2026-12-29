/*
  فاز P6 (نسخهٔ ۵۰.۰) — پایش عملیاتی فعال: نمونه‌برداری متریک و موتور هشدار پلتفرم
  ────────────────────────────────────────────────────────────────────────────
  چرا: P2 متریک لحظه‌ای ساخت (حلقهٔ کران‌دار در حافظه) و P5 سلامت پشتیبان/زمان‌بند
  را به /api/health رساند — اما هیچ «تاریخچه‌ای» وجود نداشت؛ یعنی داشبورد فقط
  می‌توانست «الان» را نشان دهد نه «روند» را، و آستانه‌های هشدار RUNBOOK (p95>۸۰۰ms
  ، rss>۱۰۲۴MB، رشد WAL، شکست پشتیبان) هیچ موتور ارزیابی‌ای نداشتند.

  این ماژول هر دو را می‌بندد:
   ۱) نمونه‌برداری دوره‌ای — هر تیک زمان‌بند (۶۰ ثانیه) یک رکورد JSONL از متریک‌ها،
      حافظهٔ فرایند، حجم DB/WAL، وضعیت پشتیبان و نگهبان ثبت می‌کند؛ گردش ۲۴ساعته
      (۱۴۴۰ نمونه) — هیچ آرایه‌ای بی‌کران رشد نمی‌کند (درس نشتی‌ممنوع P2).
   ۲) موتور هشدار عملیاتی — قواعد محض روی عکس لحظه‌ای + پنجرهٔ نمونه‌های اخیر؛
      خروجی با شدت (critical/warning/info)، پیام فارسی و اشاره به سناریوی RUNBOOK.

  لایهٔ محض (بدون fs/DB — قابل آزمون مستقیم):
   - buildSampleLine / parseSamples / rotateSampleLines
   - selectOpsAlerts
  لایهٔ عملیاتی:
   - recordOpsSample — ثبت یک نمونه واقعی (با گارد هم‌زمانی و گردش)
   - readOpsSamples — خوانش کران‌دار نمونه‌ها برای API داشبورد

  نگهداشت: db/ops/samples.jsonl در کنار فایل دیتابیس زنده (الگوی backupDirOf —
  در standalone هم مسیر درست می‌ماند)؛ دادهٔ عملیاتی زندهٔ فرایند است و در مخزن جایی
  ندارد (gitignore فاز P6).
*/
import { mkdirSync, readFileSync, appendFileSync, writeFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { metricsSnapshot } from '@/lib/metrics'
import { cache } from '@/lib/cache'
import { backupHealthSnapshot, resolveMainDbFile } from '@/lib/dbbackup'

// گردش نمونه‌ها: ۱۴۴۰ نمونه × تیک ۶۰ثانیه‌ای = ۲۴ ساعت روند پیوسته
export const OPS_SAMPLES_MAX = 1440
export const OPS_SAMPLES_FILE = 'samples.jsonl'

/** یک نمونهٔ عملیاتی — همهٔ عددی‌ها گردشده؛ پنجرهٔ چارت داشبورد همین ساختار است */
export type OpsSamplePoint = {
  ts: string // ISO UTC
  p50Ms: number
  p95Ms: number
  reqDelta: number // درخواست‌های این بازهٔ ۶۰ثانیه‌ای (دلتا شمارندهٔ سراسری)
  errDelta: number
  rssMb: number
  heapMb: number
  dbBytes: number
  walBytes: number
  cacheHitPct: number | null // null = ترافیک ناکافی برای معنادار بودن نسبت
  backupFailures: number
  watchdogResets: number
  auditWriteFailures: number
}

/** تراز یک نمونه به خط JSONL — قرارداد: هر خط یک شیء مستقل، بدون کاما انتهایی */
export function buildSampleLine(s: OpsSamplePoint): string {
  return JSON.stringify(s)
}

/**
 * تجزیهٔ کران‌دار فایل JSONL — تاب‌آور در برابر خط خراب: خط نامعتبر «پرش» می‌شود
 * و شمارش می‌گیرد؛ هرگز روی دادهٔ آسیب‌دیده throw نمی‌کند (فایل ممکن است حین
 * خاموشی ناتمام نوشته شود — داشبورد باید با بقیهٔ خطوط سالم کار کند).
 * اعتبارسنجی حداقلی: ts رشته، p50Ms/p95Ms عدد — بقیهٔ فیلدها با پیش‌فرض امن پر می‌شوند.
 */
export function parseSamples(text: string): { samples: OpsSamplePoint[]; skipped: number } {
  const samples: OpsSamplePoint[] = []
  let skipped = 0
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    try {
      const o = JSON.parse(line) as Record<string, unknown>
      if (typeof o.ts !== 'string' || typeof o.p50Ms !== 'number' || typeof o.p95Ms !== 'number') {
        skipped++
        continue
      }
      const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
      samples.push({
        ts: o.ts,
        p50Ms: Math.round(o.p50Ms * 10) / 10,
        p95Ms: Math.round(o.p95Ms * 10) / 10,
        reqDelta: num(o.reqDelta),
        errDelta: num(o.errDelta),
        rssMb: num(o.rssMb),
        heapMb: num(o.heapMb),
        dbBytes: num(o.dbBytes),
        walBytes: num(o.walBytes),
        cacheHitPct: typeof o.cacheHitPct === 'number' && Number.isFinite(o.cacheHitPct) ? o.cacheHitPct : null,
        backupFailures: num(o.backupFailures),
        watchdogResets: num(o.watchdogResets),
        auditWriteFailures: num(o.auditWriteFailures),
      })
    } catch {
      skipped++
    }
  }
  return { samples, skipped }
}

/** گردش محض — فقط جدیدترین max خط (ترتیب قدیم→جدید حفظ می‌شود؛ خطوط خالی حذف) */
export function rotateSampleLines(lines: string[], max: number): string[] {
  const kept = lines.filter((l) => l.trim().length > 0)
  if (!Number.isFinite(max) || max < 1) return []
  return kept.slice(-max)
}

// ─── موتور هشدار عملیاتی پلتفرم (لایهٔ محض) ───
// آستانه‌ها هم‌قرارداد RUNBOOK.md (بخش ۰ «نقاط پایش همیشه-فعال») و CAPACITY.md (خط SLO ۸۰۰ms)

export type OpsAlert = {
  id: string
  severity: 'critical' | 'warning' | 'info'
  title: string
  detail: string
  hint: string // اشاره به سناریوی مربوط در RUNBOOK
}

export type OpsAlertInput = {
  current: {
    p95Ms: number
    requests: number
    errors: number
    rssMb: number
    walBytes: number
    cacheHitPct: number | null
    backupFailures: number
    watchdogResets: number
  }
  recent: OpsSamplePoint[] // پنجرهٔ اخیر (تا ۵ نمونه) برای تشخیص «پایدار بودن» نقض
}

const fa = (v: number): string => v.toLocaleString('fa-IR')
const SLO_MS = 800 // CAPACITY.md — خط SLO خدمات
const WAL_WARN_BYTES = 64 * 1024 * 1024 // RUNBOOK §۲
const RSS_WARN_MB = 1024 // RUNBOOK §۷

/**
 * ارزیابی قواعد هشدار — خالص و بی‌اثر جانبی؛ خروجی مرتب بر شدت (critical اول).
 * هر قاعده فقط با «دادهٔ کافی» فعال می‌شود تا در سکوت شبانه/استارت سرد جعلی نسازد.
 */
export function selectOpsAlerts(input: OpsAlertInput): OpsAlert[] {
  const { current, recent } = input
  const out: OpsAlert[] = []

  // ۱) شکست پشتیبان — بحرانی: تداوم سرویس بدون پشتیبان سالم بی‌دفاع است (RUNBOOK §۶)
  if (current.backupFailures > 0) {
    out.push({
      id: 'backup_failures',
      severity: 'critical',
      title: 'شکست پشتیبان‌گیری ثبت شده است',
      detail: `${fa(current.backupFailures)} شکست پشتیبان گرم ثبت شده — فایل پشتیبان سالمِ تازه لازم است`,
      hint: 'RUNBOOK §۶ «شکست پشتیبان‌گیری شبانه» — POST /api/admin/backup و بررسی پیام خطا',
    })
  }

  // ۲) نقض SLO تأخیر — نقض «پایدار» (میانگین ۵ نمونهٔ اخیر) بحرانی، لحظه‌ای هشدار (RUNBOOK §۳)
  const recent5 = recent.slice(-5)
  if (recent5.length >= 5) {
    const avgP95 = recent5.reduce((a, s) => a + s.p95Ms, 0) / recent5.length
    if (avgP95 > SLO_MS) {
      out.push({
        id: 'p95_slo_sustained',
        severity: 'critical',
        title: 'نقض پایدار SLO تأخیر',
        detail: `میانگین p95 در ${fa(recent5.length)} نمونهٔ اخیر ${fa(Math.round(avgP95))}ms — بالاتر از خط SLO ${fa(SLO_MS)}ms`,
        hint: 'RUNBOOK §۳ «نقض SLO تأخیر» — خانوادهٔ داغ را از جدول زیر شناسایی کنید',
      })
    } else if (current.p95Ms > SLO_MS) {
      out.push({
        id: 'p95_slo',
        severity: 'warning',
        title: 'p95 لحظه‌ای بالای خط SLO',
        detail: `p95 سراسری اکنون ${fa(Math.round(current.p95Ms))}ms است (SLO=${fa(SLO_MS)}ms)`,
        hint: 'RUNBOOK §۳ «نقض SLO تأخیر» — اگر در نمونه‌های بعدی پایدار شد بحرانی می‌شود',
      })
    }
  } else if (current.p95Ms > SLO_MS) {
    out.push({
      id: 'p95_slo',
      severity: 'warning',
      title: 'p95 لحظه‌ای بالای خط SLO',
      detail: `p95 سراسری اکنون ${fa(Math.round(current.p95Ms))}ms است (SLO=${fa(SLO_MS)}ms)`,
      hint: 'RUNBOOK §۳ «نقض SLO تأخیر»',
    })
  }

  // ۳) رشد WAL (RUNBOOK §۲)
  if (current.walBytes > WAL_WARN_BYTES) {
    out.push({
      id: 'wal_growth',
      severity: 'warning',
      title: 'حجم WAL بالای آستانه است',
      detail: `WAL=${fa(Math.round(current.walBytes / 1048576))}MB — نگهبان checkpoint باید کوتاهش کند`,
      hint: 'RUNBOOK §۲ «رشد WAL یا پرشدن دیسک»',
    })
  }

  // ۴) فشار حافظهٔ فرایند (RUNBOOK §۷)
  if (current.rssMb > RSS_WARN_MB) {
    out.push({
      id: 'memory_pressure',
      severity: 'warning',
      title: 'مصرف حافظهٔ فرایند بالاست',
      detail: `rss=${fa(Math.round(current.rssMb))}MB — بالاتر از آستانهٔ ${fa(RSS_WARN_MB)}MB`,
      hint: 'RUNBOOK §۷ «فشار حافظهٔ فرایند»',
    })
  }

  // ۵) نرخ خطای سراسری — فقط با ترافیک کافی (پایان جعلی در استارت سرد)
  if (current.requests >= 100) {
    const errPct = (current.errors / current.requests) * 100
    if (errPct > 5) {
      out.push({
        id: 'error_rate',
        severity: 'warning',
        title: 'نرخ خطای سراسری بالاست',
        detail: `${fa(Math.round(errPct * 10) / 10)}٪ از ${fa(current.requests)} درخواست خطا داده‌اند`,
        hint: 'RUNBOOK §۱ «سلامت غیر 200» — خانوادهٔ پرخطا را از جدول زیر ببینید',
      })
    }
  }

  // ۶) فعال‌شدن نگهبان گیرِ تیک — اطلاعی: خودترمیم کار کرده اما علت باید بررسی شود
  if (current.watchdogResets > 0) {
    out.push({
      id: 'watchdog_fired',
      severity: 'info',
      title: 'نگهبان زمان‌بند یک‌بار فعال شده',
      detail: `${fa(current.watchdogResets)} بار پرچم تیکِ گیرکرده خودترمیم شد`,
      hint: 'RUNBOOK «گیر زمان‌بند» — durationMs تیک‌ها را بررسی کنید',
    })
  }

  // ۷) نرخ پایین hit کش — فقط با ترافیک معنادار
  if (current.cacheHitPct !== null && current.cacheHitPct < 50 && current.requests >= 1000) {
    out.push({
      id: 'cache_hit_low',
      severity: 'info',
      title: 'نرخ hit کش پایین‌تر از انتظار',
      detail: `hit=${fa(Math.round(current.cacheHitPct))}٪ — شاید الگوی دسترسی تغییر کرده یا بامپ نسخه‌ها زیاد است`,
      hint: 'جدول خانواده‌های داغ زیر — بامپ‌های مکرر نسخهٔ سازمان را بررسی کنید',
    })
  }

  const rank = { critical: 0, warning: 1, info: 2 } as const
  return out.sort((a, b) => rank[a.severity] - rank[b.severity])
}

// ─── لایهٔ عملیاتی ───

type G = typeof globalThis & {
  __karaOpsSampleRunning?: boolean
  __karaOpsSampleCount?: number
  __karaOpsLastCounters?: { req: number; err: number }
}
function g(): G {
  return globalThis as G
}

/** پوشهٔ نمونه‌ها — کنار فایل دیتابیس زنده (الگوی backupDirOf)؛ فالبک: cwd/db/ops */
async function opsDir(): Promise<string> {
  try {
    const mainDbFile = await resolveMainDbFile()
    if (mainDbFile) return path.join(path.dirname(mainDbFile), 'ops')
  } catch {
    /* DB هنوز آماده نیست — فالبک مسیر پروژه */
  }
  return path.join(process.cwd(), 'db', 'ops')
}

/**
 * ثبت یک نمونهٔ واقعی — از تیک زمان‌بند و (برای آزمون) مستقیم فراخوانی‌پذیر.
 * گارد هم‌زمانی روی globalThis؛ گردش خودکار پس از سقف ۱۴۴۰ نمونه.
 */
export async function recordOpsSample(): Promise<{ ok: boolean; file?: string; samples?: number; rotated?: boolean; error?: string }> {
  const G = g()
  if (G.__karaOpsSampleRunning) {
    return { ok: false, error: 'نمونه‌برداری دیگری در جریان است' }
  }
  G.__karaOpsSampleRunning = true
  try {
    const m = metricsSnapshot()
    const mem = process.memoryUsage()
    const backup = backupHealthSnapshot()
    const cs = cache.stats()
    const sch = (G as { __karaSchedulerHealth?: { watchdogResets?: number } }).__karaSchedulerHealth

    let dbBytes = 0
    let walBytes = 0
    try {
      const mainDbFile = await resolveMainDbFile()
      if (mainDbFile) {
        try {
          dbBytes = statSync(mainDbFile).size
        } catch {
          dbBytes = 0
        }
        try {
          walBytes = statSync(`${mainDbFile}-wal`).size
        } catch {
          walBytes = 0 // نبود WAL = checkpoint کامل شده
        }
      }
    } catch {
      /* حجم‌ها اختیاری‌اند — هستهٔ نمونه متریک‌های فرایند است */
    }

    // دلتای ترافیک بازهٔ اخیر — از شمارندهٔ قبلی نمونه (صفر تخصیص، بدون تاریخچه‌خوانی)
    const last = G.__karaOpsLastCounters
    const reqDelta = last ? Math.max(0, m.global.requests - last.req) : 0
    const errDelta = last ? Math.max(0, m.global.errors - last.err) : 0
    G.__karaOpsLastCounters = { req: m.global.requests, err: m.global.errors }

    const sample: OpsSamplePoint = {
      ts: new Date().toISOString(),
      p50Ms: Math.round(m.global.p50Ms * 10) / 10,
      p95Ms: Math.round(m.global.p95Ms * 10) / 10,
      reqDelta,
      errDelta,
      rssMb: Math.round((mem.rss / 1048576) * 10) / 10,
      heapMb: Math.round((mem.heapUsed / 1048576) * 10) / 10,
      dbBytes,
      walBytes,
      cacheHitPct: cs.hits + cs.misses > 0 ? Math.round((cs.hits / (cs.hits + cs.misses)) * 1000) / 10 : null,
      backupFailures: backup.failures,
      watchdogResets: sch?.watchdogResets ?? 0,
      auditWriteFailures: 0,
    }
    // شکست‌های نوشتن ممیز — از snapshot ممیز اگر در دسترس بود (وارداتی تنبل برای پرهیز از چرخه)
    try {
      const { auditHealthSnapshot } = await import('@/lib/audit')
      sample.auditWriteFailures = auditHealthSnapshot().writeFailures
    } catch {
      /* اختیاری */
    }

    const dir = await opsDir()
    try {
      mkdirSync(dir, { recursive: true })
    } catch (e) {
      return { ok: false, error: `ساخت پوشهٔ نمونه‌ها ناممکن: ${String(e)}` }
    }
    const file = path.join(dir, OPS_SAMPLES_FILE)
    appendFileSync(file, `${buildSampleLine(sample)}\n`)

    // گردش — شمارندهٔ درون‌فرایندی؛ پس از بوت، اولین ثبت، شمارندهٔ واقعی را از فایل می‌خواند
    let count = G.__karaOpsSampleCount ?? -1
    if (count < 0) {
      try {
        count = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim().length > 0).length
      } catch {
        count = 1
      }
    } else {
      count += 1
    }
    let rotated = false
    if (count > OPS_SAMPLES_MAX) {
      try {
        const lines = readFileSync(file, 'utf8').split('\n')
        writeFileSync(file, rotateSampleLines(lines, OPS_SAMPLES_MAX).join('\n') + '\n')
        count = OPS_SAMPLES_MAX
        rotated = true
      } catch {
        /* گردش در دور بعد تلاش می‌شود — ثبت نمونه مهم‌تر است */
      }
    }
    G.__karaOpsSampleCount = count
    return { ok: true, file, samples: count, rotated }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  } finally {
    G.__karaOpsSampleRunning = false
  }
}

/** خوانش کران‌دار نمونه‌ها برای API داشبورد — فایل غایب/خراب پاس تمیز می‌دهد */
export async function readOpsSamples(limit = 720): Promise<{ samples: OpsSamplePoint[]; skipped: number }> {
  try {
    const dir = await opsDir()
    const text = readFileSync(path.join(dir, OPS_SAMPLES_FILE), 'utf8')
    const parsed = parseSamples(text)
    return { samples: parsed.samples.slice(-limit), skipped: parsed.skipped }
  } catch {
    return { samples: [], skipped: 0 }
  }
}

// فاز P6 — اسکوپ ماژولی: قرارداد مشترک ماژول‌های اسکلت
export {}
