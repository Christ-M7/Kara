// زمان‌بند درون‌فرایندی کارا — دلتا ۵.۰-۱
// هر ۶۰ ثانیه سررسیدهای برنامه‌های تکراری را پردازش می‌کند.
// در اسکلت (تک‌سرور) کافی و مطمئن است؛ در نسخه عملیاتی چندنودی، جایگزین
// «مستأجر بندی» می‌شود (مثلاً کرون اختصاصی + قفل ردیفی) — مرز انتزاع همان
// runDueRecurrences است که بدون تغییر جابجا می‌شود.

import { runDueRecurrences } from './recurrence'

const FIRST_TICK_MS = 15_000 // فرصت برای آماده‌سازی دیتابیس (predev db:ensure)
const TICK_MS = 60_000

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
  }

  const first = setTimeout(tick, FIRST_TICK_MS)
  first.unref?.()
  const interval = setInterval(tick, TICK_MS)
  interval.unref?.()
}
