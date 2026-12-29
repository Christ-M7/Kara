import { type NextRequest } from 'next/server'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'
import { readOpsSamples, selectOpsAlerts } from '@/lib/opssample'
import { metricsSnapshot } from '@/lib/metrics'
import { backupHealthSnapshot, resolveMainDbFile } from '@/lib/dbbackup'
import { cache } from '@/lib/cache'
import { statSync } from 'node:fs'

/*
  فاز P6 (نسخهٔ ۵۰.۰) — API پایش عملیاتی ادمین
   GET /api/admin/monitoring — وضعیت لحظه‌ای (متریک/حافظه/DB/WAL/پشتیبان/زمان‌بند)
   + روند تاریخی نمونه‌ها (تا ۷۲۰ نمونه = ۱۲ ساعت) + هشدارهای فعال موتور P6
   + خانواده‌های داغ برای جدول تشخیص.
  گارد: SUPERADMIN/AUDITOR — دادهٔ عملیاتی کل پلتفرم است و خانوادهٔ متریک
  «admin:monitoring» خودش زیر پایش P2 می‌ماند.
*/

// وضعیت نگهبان زمان‌بند — همان قرارداد /api/health (بدون چرخهٔ وابستگی با scheduler)
function schedulerHealth(): { lastTickAt: string | null; lastTickMs: number | null; watchdogResets: number } {
  const g = globalThis as { __karaSchedulerHealth?: { lastTickAt: string | null; lastTickMs: number | null; watchdogResets: number } }
  const h = g.__karaSchedulerHealth
  return {
    lastTickAt: h?.lastTickAt ?? null,
    lastTickMs: h?.lastTickMs ?? null,
    watchdogResets: h?.watchdogResets ?? 0,
  }
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'AUDITOR')

    const { samples, skipped } = await readOpsSamples(720)
    const m = metricsSnapshot()
    const mem = process.memoryUsage()
    const backup = backupHealthSnapshot()
    const sch = schedulerHealth()
    const cs = cache.stats()

    // حجم DB/WAL از مسیر واقعی حل‌شده (الگوی /api/health)
    let dbBytes: number | null = null
    let walBytes: number | null = null
    try {
      const mainDbFile = await resolveMainDbFile()
      if (mainDbFile) {
        try {
          dbBytes = statSync(mainDbFile).size
        } catch {
          dbBytes = null
        }
        try {
          walBytes = statSync(`${mainDbFile}-wal`).size
        } catch {
          walBytes = 0 // نبود WAL = checkpoint کامل شده
        }
      }
    } catch {
      /* حجم‌ها اختیاری‌اند */
    }

    const total = m.global.requests
    const cacheHitPct = cs.hits + cs.misses > 0 ? Math.round((cs.hits / (cs.hits + cs.misses)) * 1000) / 10 : null
    const rssMb = Math.round((mem.rss / 1048576) * 10) / 10

    const alerts = selectOpsAlerts({
      current: {
        p95Ms: m.global.p95Ms,
        requests: total,
        errors: m.global.errors,
        rssMb,
        walBytes: walBytes ?? 0,
        cacheHitPct,
        backupFailures: backup.failures,
        watchdogResets: sch.watchdogResets,
      },
      recent: samples.slice(-5),
    })

    return jsonOk({
      current: {
        p50Ms: m.global.p50Ms,
        p95Ms: m.global.p95Ms,
        requests: total,
        errors: m.global.errors,
        errorRatePct: total >= 100 ? Math.round((m.global.errors / total) * 1000) / 10 : null,
        rssMb,
        heapMb: Math.round((mem.heapUsed / 1048576) * 10) / 10,
        dbBytes,
        walBytes,
        cacheHitPct,
        uptimeSec: m.uptimeSec,
      },
      samples,
      skipped,
      alerts,
      backup,
      scheduler: sch,
      families: m.families,
      generatedAt: new Date().toISOString(),
    })
  }, 'admin:monitoring')
}
