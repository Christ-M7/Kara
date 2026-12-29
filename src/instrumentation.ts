// نقطه نصب زمان‌بند درون‌فرایندی — Next.js فقط یک‌بار در هر فرایند اجرا می‌کند.
// در اسکلت: فعال‌سازی موتور فاکتورهای تکراری روی runtime سروری nodejs.
// فاز P4 (نسخهٔ ۴۸.۰): دروازهٔ آماده‌به‌استقرار — در production، پیکربندی خطرناک
// (رمز ضعیف/فلگ OTP آزمایشی/DB نامعلوم) بوت را قبل از پذیرش ترافیک می‌شکند.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.NODE_ENV === 'production') {
      const { deploymentReadiness } = await import('@/lib/deploy')
      const readiness = deploymentReadiness(process.env as unknown as Record<string, string | undefined>)
      if (!readiness.ok) {
        console.error('[deploy] استقرار ممنوع — موانع:', readiness.blockers)
        throw new Error(`استقرار production ممنوع است: ${readiness.blockers.join(' | ')}`)
      }
      if (readiness.advisories.length > 0) {
        console.warn('[deploy] هشدارهای استقرار:', readiness.advisories)
      }
    }
    const { startScheduler } = await import('@/lib/scheduler')
    startScheduler()
  }
}
