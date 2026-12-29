import { handle, jsonOk } from '@/lib/api'
import { db } from '@/lib/db'
import { cache } from '@/lib/cache'
import { auditHealthSnapshot } from '@/lib/audit'
import { metricsSnapshot } from '@/lib/metrics'
import { backupHealthSnapshot } from '@/lib/dbbackup'
import { statSync } from 'node:fs'

// Endpoint سلامت برای مانیتورینگ/آپ‌تایم — بدون احراز هویت، بدون داده حساس.
// بررسی اتصال دیتابیس با کوئری سبک؛ نسخه و عمر فرایند گزارش می‌شود.
// فاز ۸ (نسخهٔ ۲۷.۰): آمار کش هوشمند و وضعیت نگهبان زمان‌بند هم گزارش می‌شود
// تا سلامت عملیاتی (کارایی + پایداری) از یک نقطه قابل پایش باشد.
// فاز P1: حالت journal دیتابیس هم گزارش می‌شود تا فعال بودن WAL (شتاب همزمانی)
// از نقطهٔ پایش عملیاتی قابل راستی‌آزمایی باشد.
// فاز P2 (نسخهٔ ۴۶.۰) — عمق پایش عملیاتی:
//  ۱) میکروکش پویش پرهزینه (SELECT 1 + PRAGMA + حجم فایل‌ها) با TTL ۵ثانیه —
//     مانیتور آپ‌تایم و سیلِ پرس‌وجو دیگر هر بار DB را نمی‌کوبند؛ هدر
//     X-Health-Cache (HIT/MISS) قابل راستی‌آزمایی است. بخش سبک پاسخ
//     (timestamp/uptime/آمار کش/متریک‌ها/حافظه) هر بار تازه محاسبه می‌شود.
//  ۲) مصرف حافظهٔ فرایند (heap/rss) — پایان کوری به نشتی حافظه.
//  ۳) حجم فایل دیتابیس و WAL — نگهبان checkpoint در db.ts با این هم‌خوان است.
//  ۴) متریک‌های تأخیر سراسری و خانواده‌های داغ (p50/p95/p99/نرخ خطا/کندترین‌ها)
//     از metrics.ts — پاسخ «آیا پلتفورم زیر بار کم می‌آورد» از ادعا به اندازه.
const BOOT_TS = Date.now()

type DbProbe = {
  dbOk: boolean
  journalMode: string | null
  mainBytes: number | null
  walBytes: number | null
}

// پویش پرهزینهٔ DB — تا ۵ ثانیه از کش درون‌فرایند (orgId=null؛ بامپ نسخهٔ سازمان به آن نمی‌خورد)
async function probeDb(): Promise<{ probe: DbProbe; cached: boolean }> {
  const KEY = 'health:probe'
  const found = cache.get(KEY)
  if (found.hit) return { probe: found.value as DbProbe, cached: true }
  const result: DbProbe = { dbOk: false, journalMode: null, mainBytes: null, walBytes: null }
  try {
    await db.$queryRaw`SELECT 1`
    result.dbOk = true
  } catch {
    result.dbOk = false
  }
  if (result.dbOk) {
    try {
      const jm = await db.$queryRawUnsafe<Array<{ journal_mode?: string }>>('PRAGMA journal_mode')
      result.journalMode = jm[0]?.journal_mode ?? null
    } catch {
      result.journalMode = null
    }
    try {
      // حجم فایل اصلی + WAL از database_list (مسیر واقعی حل‌شده) — شکست بی‌اهمیت است
      const lst = await db.$queryRawUnsafe<Array<{ file?: string }>>('PRAGMA database_list')
      const mainFile = lst.find((r) => r.file && r.file.length > 0)?.file ?? null
      if (mainFile) {
        try {
          result.mainBytes = statSync(mainFile).size
        } catch {
          result.mainBytes = null
        }
        try {
          result.walBytes = statSync(`${mainFile}-wal`).size
        } catch {
          result.walBytes = 0 // نبود فایل WAL = WAL خالی یا checkpoint کامل شده
        }
      }
    } catch {
      // خواندن مسیرها اختیاری است — هستهٔ سلامت (dbOk) مستقل است
    }
  }
  // فقط پویش موفق کش می‌شود — DB ناسالم تا رفع، هر بار زنده چک می‌شود
  if (result.dbOk) cache.set(KEY, result, 5_000)
  return { probe: result, cached: false }
}

export async function GET() {
  return handle(async () => {
    const { probe, cached } = await probeDb()
    const stats = cache.stats()
    const mem = process.memoryUsage()
    const res = jsonOk({
      ok: probe.dbOk,
      db: probe.dbOk,
      journalMode: probe.journalMode,
      // فاز P2 — عمق پایش
      dbSizeBytes: probe.mainBytes,
      walBytes: probe.walBytes,
      memory: {
        heapUsedMb: Math.round((mem.heapUsed / 1048576) * 10) / 10,
        heapTotalMb: Math.round((mem.heapTotal / 1048576) * 10) / 10,
        rssMb: Math.round((mem.rss / 1048576) * 10) / 10,
      },
      metrics: metricsSnapshot(),
      version: process.env.npm_package_version ?? null,
      uptimeSec: Math.floor((Date.now() - BOOT_TS) / 1000),
      timestamp: new Date().toISOString(),
      // فاز ۸ — پایش کارایی
      cache: {
        hits: stats.hits,
        misses: stats.misses,
        stores: stats.stores,
        evictions: stats.evictions,
        invalidations: stats.invalidations,
        size: stats.size,
        hitRatePct: stats.hits + stats.misses > 0 ? Math.round((stats.hits / (stats.hits + stats.misses)) * 100) : null,
      },
      scheduler: schedulerHealth(),
      // فاز ۱۳: پایش سلامت زنجیرهٔ ممیز — شکست نوشتن دیگر بی‌صدا نیست
      audit: auditHealthSnapshot(),
      // فاز P5: پایش سلامت پشتیبان‌گیری گرم — شکست پشتیبان شبانه دیگر بی‌صدا نیست
      backup: backupHealthSnapshot(),
    })
    res.headers.set('x-health-cache', cached ? 'HIT' : 'MISS')
    return res
  }, 'health')
}

// وضعیت نگهبان زمان‌بند — بدون ورود مستقیم به ماژول زمان‌بند (بدون چرخهٔ وابستگی)
function schedulerHealth(): { lastTickAt: string | null; lastTickMs: number | null; watchdogResets: number } {
  const g = globalThis as { __karaSchedulerHealth?: { lastTickAt: string | null; lastTickMs: number | null; watchdogResets: number } }
  const h = g.__karaSchedulerHealth
  return {
    lastTickAt: h?.lastTickAt ?? null,
    lastTickMs: h?.lastTickMs ?? null,
    watchdogResets: h?.watchdogResets ?? 0,
  }
}
