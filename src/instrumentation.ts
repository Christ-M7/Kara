// نقطه نصب زمان‌بند درون‌فرایندی — Next.js فقط یک‌بار در هر فرایند اجرا می‌کند.
// در اسکلت: فعال‌سازی موتور فاکتورهای تکراری روی runtime سروری nodejs.
// فاز P4 (نسخهٔ ۴۸.۰): دروازهٔ آماده‌به‌استقرار — در production، پیکربندی خطرناک
// (رمز ضعیف/فلگ OTP آزمایشی/DB نامعلوم) بوت را قبل از پذیرش ترافیک می‌شکند.
// فاز P7 (نسخهٔ ۵۱.۰): گاردهای فرایند (خاموشی آرام/fail-fast) + دفتر رخداد عملیاتی —
// رخداد BOOT و DEPLOY_BLOCKED ماندگار ثبت می‌شوند (پایان شواهد صفر پس از ری‌استارت).
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.NODE_ENV === 'production') {
      const { deploymentReadiness } = await import('@/lib/deploy')
      const readiness = deploymentReadiness(process.env as unknown as Record<string, string | undefined>)
      if (!readiness.ok) {
        console.error('[deploy] استقرار ممنوع — موانع:', readiness.blockers)
        try {
          const { appendOpsEvent } = await import('@/lib/opsevent')
          await appendOpsEvent('DEPLOY_BLOCKED', 'critical', 'استقرار production ممنوع — پیکربندی خطرناک', {
            blockers: readiness.blockers,
          })
        } catch {
          /* ثبت رخداد هرگز بوت را نمی‌شکند */
        }
        throw new Error(`استقرار production ممنوع است: ${readiness.blockers.join(' | ')}`)
      }
      if (readiness.advisories.length > 0) {
        console.warn('[deploy] هشدارهای استقرار:', readiness.advisories)
      }
      // فاز P7: گاردهای خاموشی آرام (SIGTERM/SIGINT/uncaughtException) — فقط production
      try {
        const { installProcessGuards } = await import('@/lib/shutdown')
        const guards = installProcessGuards()
        if (guards.already) console.warn('[shutdown] گاردهای فرایند قبلاً نصب بودند')
      } catch (error) {
        console.error('[shutdown] نصب گاردهای فرایند شکست خورد:', error)
      }
    }
    const { startScheduler } = await import('@/lib/scheduler')
    startScheduler()
    // فاز P7: رخداد BOOT — خط زمانی عملیاتی از هر بالا آمدن شروع می‌شود
    try {
      const { appendOpsEvent } = await import('@/lib/opsevent')
      void appendOpsEvent('BOOT', 'info', 'فرایند کارا بالا آمد', {
        pid: process.pid,
        nodeEnv: process.env.NODE_ENV ?? null,
        production: process.env.NODE_ENV === 'production',
      })
    } catch {
      /* رخداد بوت اختیاری است */
    }
  }
}
