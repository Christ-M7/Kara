// قفل درون-فرایندی به‌ازای کلید (مثلاً wallet:<orgId>)
// در اسکلت SQLite: نویسنده‌ها باید سریال شوند تا «database is locked» رخ ندهد.
// در نسخه عملیاتی PostgreSQL: قفل ردیفی SELECT ... FOR UPDATE جایگزین می‌شود؛
// فراخوان‌ها بدون تغییر باقی می‌مانند (همان مرز انتزاع مستند در wallet.ts).

const locks = new Map<string, Promise<unknown>>()

export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve()
  // اجرای fn پس از تسویه صف قبلی — حتی اگر قبلی خطا داده باشد
  const run = prev.then(fn, fn)
  // نقطه انتهای صف برای این کلید
  const tail = run.then(
    () => undefined,
    () => undefined,
  )
  locks.set(key, tail)
  // پاکسازی: اگر این همان انتهای صف باشد پس از تسویه حذف می‌شود
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key)
  })
  return run
}
