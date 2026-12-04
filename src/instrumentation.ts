// نقطه نصب زمان‌بند درون‌فرایندی — Next.js فقط یک‌بار در هر فرایند اجرا می‌کند.
// در اسکلت: فعال‌سازی موتور فاکتورهای تکراری روی runtime سروری nodejs.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startScheduler } = await import('@/lib/scheduler')
    startScheduler()
  }
}
