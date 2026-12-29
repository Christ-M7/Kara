// زمان‌بند درون‌فرایندی کارا — دلتا ۵.۰-۱
// هر ۶۰ ثانیه سررسیدهای برنامه‌های تکراری را پردازش می‌کند.
// در اسکلت (تک‌سرور) کافی و مطمئن است؛ در نسخه عملیاتی چندنودی، جایگزین
// «مستأجر بندی» می‌شود (مثلاً کرون اختصاصی + قفل ردیفی) — مرز انتزاع همان
// runDueRecurrences است که بدون تغییر جابجا می‌شود.

import { runDueRecurrences } from './recurrence'
import { evaluateAlerts } from './alerts'
import { runWeeklyDigestNotifications } from './digest'
import { db } from '@/lib/db'

const FIRST_TICK_MS = 15_000 // فرصت برای آماده‌سازی دیتابیس (predev db:ensure)
const TICK_MS = 60_000
// خلاصهٔ هفتگی دورهای (نسخهٔ ۱۵.۰) — پنجرهٔ بررسی هر تیک؛ خود اعلان ضدتکرار هفتگی دارد
const DIGEST_WEEK_MS = 7 * 24 * 60 * 60 * 1000
// فاز ۱۳: پاکسازی دوره‌ای رکوردهای فنی — بازهٔ اجرا (روزانه)
const CLEANUP_DAY_MS = 24 * 60 * 60 * 1000

/*
  فاز ۱۳ — سیاست نگهداشت دادهٔ فنی (بازهٔ TTL):
  - OtpCode: کدهای مصرف‌شده/منقضی پس از ۷ روز حذف می‌شوند (هش کد + شماره = PII)
  - Session: منقضی یا ابطال‌شده پس از ۹۰ روز حذف می‌شود (user-agent = PII)
  - Event: رویدادهای رفتاری پس از ۱۸۰ روز حذف می‌شوند (پایهٔ تحلیل؛ ممیز جداست)
  پیش‌تر هیچ‌کدام هرگز پاک نمی‌شدند و جدول‌ها بی‌کران رشد می‌کردند.
*/
async function runRetentionCleanup(): Promise<{ otp: number; session: number; event: number }> {
  const now = Date.now()
  const otpCutoff = new Date(now - 7 * CLEANUP_DAY_MS)
  const sessionCutoff = new Date(now - 90 * CLEANUP_DAY_MS)
  const eventCutoff = new Date(now - 180 * CLEANUP_DAY_MS)

  const [otp, session, event] = await Promise.all([
    db.otpCode.deleteMany({
      where: {
        OR: [
          { consumedAt: { not: null, lt: otpCutoff } },
          { expiresAt: { lt: otpCutoff } },
        ],
      },
    }),
    db.session.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: sessionCutoff } },
          { revokedAt: { not: null, lt: sessionCutoff } },
        ],
      },
    }),
    db.event.deleteMany({ where: { createdAt: { lt: eventCutoff } } }),
  ])
  return { otp: otp.count, session: session.count, event: event.count }
}

export function startScheduler(): void {
  const g = globalThis as { __karaScheduler?: boolean }
  if (g.__karaScheduler) return
  g.__karaScheduler = true
  console.log('[scheduler] زمان‌بند فاکتورهای تکراری فعال شد (هر ۶۰ ثانیه)')

  // فاز ۷ (نسخهٔ ۲۶.۰): گارد هم‌پوشانی تیک — پیش از این اگر یک تیک بیش از ۶۰
  // ثانیه طول می‌کشید (سازمان‌های زیاد × کوئری‌های سنگین هشدارها)، تیک بعدی
  // موازی می‌آمد و دو ارزیابی هم‌زمان هشدار با lastFiredAt مشترک اعلان تکراری
  // و دوبارِ بار DB می‌ساخت. اکنون تیکِ در جریان، تیک جدید را کامل رد می‌کند.
  // فاز ۸ (نسخهٔ ۲۷.۰): نگهبان گیرِ تیک — اگر تیک بیش از ۵ دقیقه در جریان
  // بماند (DB گیرکرده)، پرچم running به‌صورت خودترمیم ریست می‌شود وگرنه همهٔ
  // تیک‌های آینده برای همیشه بی‌صدا رد می‌شدند؛ مدت هر تیک هم ثبت و از
  // /api/health قابل پایش است.
  let running = false
  let tickStartedAt = 0
  const WATCHDOG_MS = 5 * 60 * 1000
  const healthState = ((): { lastTickAt: string | null; lastTickMs: number | null; watchdogResets: number } => {
    const g2 = globalThis as { __karaSchedulerHealth?: { lastTickAt: string | null; lastTickMs: number | null; watchdogResets: number } }
    if (!g2.__karaSchedulerHealth) g2.__karaSchedulerHealth = { lastTickAt: null, lastTickMs: null, watchdogResets: 0 }
    return g2.__karaSchedulerHealth
  })()

  const tick = async () => {
    if (running) {
      // نگهبان: تیکِ در جریان اگر بیش از ۵ دقیقه بماند، گیر واقعی است — خودترمیم
      if (tickStartedAt > 0 && Date.now() - tickStartedAt > WATCHDOG_MS) {
        console.error(`[scheduler] نگهبان: تیک بیش از ۵ دقیقه گیر کرده بود — پرچم بازنشانی شد (#${healthState.watchdogResets + 1})`)
        healthState.watchdogResets++
        running = false
      } else {
        return
      }
    }
    running = true
    tickStartedAt = Date.now()
    try {
      try {
        const res = await runDueRecurrences()
        if (res.processed > 0) {
          console.log(`[scheduler] ${res.processed} سررسید پردازش شد — ${res.createdInvoiceIds.length} فاکتور ساخته شد`)
        }
      } catch (error) {
        // دیتابیس در لحظه راه‌اندازی ممکن است هنوز آماده نباشد — فقط لاگ
        console.error('[scheduler] خطای پردازش سررسیدها:', error)
      }
      try {
        // نسخه ۹.۰: ارزیابی هشدارهای هوشمند — عبور از آستانه با دوره خنک‌کاری ۲۴ ساعته
        const alerts = await evaluateAlerts()
        if (alerts.fired > 0) {
          console.log(`[scheduler] ${alerts.fired} هشدار هوشمند از ${alerts.evaluated} قاعده فعال صادر شد`)
        }
      } catch (error) {
        console.error('[scheduler] خطای ارزیابی هشدارهای هوشمند:', error)
      }
      try {
        // نسخه ۱۵.۰: خلاصهٔ هفتگی دورهای — اعلان WEEKLY_DIGEST با گارد ضدتکرار هفتگی
        // اجرای سبک: فقط در تیک‌هایی که به مرز هفته می‌خورند بررسی می‌شود
        const digestState = g as { __karaDigestLastRun?: number }
        const last = digestState.__karaDigestLastRun ?? 0
        if (Date.now() - last >= DIGEST_WEEK_MS - 2 * TICK_MS) {
          digestState.__karaDigestLastRun = Date.now()
          const created = await runWeeklyDigestNotifications()
          if (created > 0) {
            console.log(`[scheduler] ${created} اعلان خلاصهٔ هفتگی ساخته شد`)
          }
        }
      } catch (error) {
        console.error('[scheduler] خطای ساخت خلاصهٔ هفتگی:', error)
      }
      try {
        // فاز ۱۳: پاکسازی دوره‌ای OTP/نشست/رویداد — روزانه یک‌بار در نخستین تیکِ
        // پس از مرز روز؛ جدول‌های فنی دیگر بی‌کران رشد نمی‌کنند
        const cleanupState = g as { __karaCleanupLastDay?: string }
        const today = new Date().toISOString().slice(0, 10)
        if (cleanupState.__karaCleanupLastDay !== today) {
          cleanupState.__karaCleanupLastDay = today
          const res = await runRetentionCleanup()
          if (res.otp + res.session + res.event > 0) {
            console.log(`[scheduler] پاکسازی نگهداشت: ${res.otp} کد OTP، ${res.session} نشست، ${res.event} رویداد حذف شد`)
          }
        }
      } catch (error) {
        console.error('[scheduler] خطای پاکسازی نگهداشت:', error)
      }
      try {
        // فاز P5 (نسخهٔ ۴۹.۰): پشتیبان‌گیری گرم شبانه — روزانه یک‌بار در نخستین تیکِ
        // پس از مرز روز (بعد از پاکسازی نگهداشت؛ پشتیبان از دادهٔ تمیز گرفته می‌شود).
        // شکست پشتیبان هرگز تیک را نمی‌شکند — شمارندهٔ شکست در /api/health (بخش backup)
        // قابل پایش است و RUNBOOK سناریوی «شکست پشتیبان شبانه» را پوشش می‌دهد.
        const backupState = g as { __karaBackupLastDay?: string }
        const today2 = new Date().toISOString().slice(0, 10)
        if (backupState.__karaBackupLastDay !== today2) {
          backupState.__karaBackupLastDay = today2
          const { runHotBackup } = await import('@/lib/dbbackup')
          const res = await runHotBackup()
          if (res.ok) {
            console.log(`[scheduler] پشتیبان شبانه سالم: ${res.file} (${Math.round(res.bytes / 1024)}KB در ${res.ms}ms، گردش: ${res.pruned.length})`)
          } else {
            console.error(`[scheduler] پشتیبان شبانه شکست خورد: ${res.error}`)
          }
        }
      } catch (error) {
        console.error('[scheduler] خطای پشتیبان‌گیری شبانه:', error)
      }
      try {
        // فاز P6 (نسخهٔ ۵۰.۰): نمونه‌برداری عملیاتی دوره‌ای — هر تیک یک نمونه از
        // متریک/حافظه/DB/WAL/پشتیبان در db/ops/samples.jsonl ثبت می‌کند تا داشبورد
        // «پایش عملیاتی» روند واقعی (نه فقط لحظه) را چارت کند و موتور هشدار
        // RUNBOOK روی تاریخچه ارزیابی شود. شکست نمونه‌برداری هرگز تیک را نمی‌شکند
        // و گردش ۱۴۴۰نمونه‌ای هیچ رشد بی‌کرانی نمی‌سازد.
        const { recordOpsSample } = await import('@/lib/opssample')
        const sres = await recordOpsSample()
        if (!sres.ok) {
          console.error(`[scheduler] نمونه‌برداری عملیاتی شکست خورد: ${sres.error}`)
        }
      } catch (error) {
        console.error('[scheduler] خطای نمونه‌برداری عملیاتی:', error)
      }
    } finally {
      running = false
      healthState.lastTickMs = Date.now() - tickStartedAt
      healthState.lastTickAt = new Date().toISOString()
      if (healthState.lastTickMs > 5000) {
        console.warn(`[scheduler] تیک ${healthState.lastTickMs}ms طول کشید — سنگین‌تر از معمول`)
      }
    }
  }

  const first = setTimeout(tick, FIRST_TICK_MS)
  first.unref?.()
  const interval = setInterval(tick, TICK_MS)
  interval.unref?.()
}
