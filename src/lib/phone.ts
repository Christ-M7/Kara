// نرمال‌سازی شماره موبایل ایران: پذیرش ۰۹xx / 9xx / +98 / 98 / 0098 و ارقام فارسی
export function normalizePhone(raw?: string | null): string | null {
  if (!raw) return null
  let p = raw
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[\s\-()]/g, '')
    .replace(/^\+/, '')
    .replace(/\D/g, '')
  if (p.startsWith('0098')) p = p.slice(4)
  else if (p.startsWith('98')) p = p.slice(2)
  if (p.length === 10 && p.startsWith('9')) p = '0' + p
  return /^09\d{9}$/.test(p) ? p : null
}
