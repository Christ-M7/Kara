// زمان‌بند درون‌فرایندی کارا — دلتا ۵.۰-۱
// هر ۶۰ ثانیه سررسیدهای برنامه‌های تکراری را پردازش می‌کند.
// در اسکلت (تک‌سرور) کافی و مطمئن است؛ در نسخه عملیاتی چندنودی، جایگزین
// «مستأجر بندی» می‌شود (مثلاً کرون اختصاصی + قفل ردیفی) — مرز انتزاع همان
// runDueRecurrences است که بدون تغییر جابجا می‌شود.

import { runDueRecurrences } from './recurrence'
import { evaluateAlerts } from './alerts'
import { runWeeklyDigestNotifications } from './digest'

const FIRST_TICK_MS = 15_000 // فرصت برای آماده‌سازی دیتابیس (predev db:ensure)
const TICK_MS = 60_000
// خلاصهٔ هفتگی دورهای (نسخهٔ ۱۵.۰) — پنجرهٔ بررسی هر تیک؛ خود اعلان ضدتکرار هفتگی دارد
const DIGEST_WEEK_MS = 7 * 24 * 60 * 60 * 1000

export function startScheduler(): void {
  const g = globalThis as { __karaScheduler?: boolean }
  if (g.__karaScheduler) return
  g.__karaScheduler = true
  console.log('[scheduler] زمان‌بند فاکتورهای تکراری فعال شد (هر ۶۰ ثانیه)')

  const tick = async () => {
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
  }

  const first = setTimeout(tick, FIRST_TICK_MS)
  first.unref?.()
  const interval = setInterval(tick, TICK_MS)
  interval.unref?.()
}
