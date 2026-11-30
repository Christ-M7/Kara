// ابزارهای مبلغ و تاریخ — امن برای استفاده در کلاینت

export function formatToman(value: number | bigint): string {
  const n = typeof value === 'bigint' ? Number(value) : value
  return new Intl.NumberFormat('fa-IR').format(n)
}

// تبدیل ارقام فارسی/عربی و حذف جداکننده‌ها؛ خروجی عدد صحیح تومان
export function parseAmount(input: string): number | null {
  const normalized = input
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[,٬،.\s]/g, '')
  if (!/^\d+$/.test(normalized)) return null
  const n = Number(normalized)
  if (!Number.isFinite(n) || n <= 0 || n > 1e12) return null
  return n
}

export function formatDateFa(d: string | Date | null | undefined): string {
  if (!d) return '—'
  const date = typeof d === 'string' ? new Date(d) : d
  return new Intl.DateTimeFormat('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

export function formatDateTimeFa(d: string | Date | null | undefined): string {
  if (!d) return '—'
  const date = typeof d === 'string' ? new Date(d) : d
  return new Intl.DateTimeFormat('fa-IR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

// موتور مالیات بر ارزش افزوده — نرخ از پارامتر قابل‌تنظیم می‌آید (دلتا ۲.۱-۱)
export function calcTax(subtotal: number, ratePercent: number): { taxAmount: number; total: number } {
  const taxAmount = Math.round((subtotal * ratePercent) / 100)
  return { taxAmount, total: subtotal + taxAmount }
}
