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

// ─── عدد به حروف فارسی — برای فاکتور چاپی رسمی (دلتا ۳.۰-۲) ───
// تبدیل عدد صحیح تا هزار تریلیون به متن فارسی؛ بدون وابستگی خارجی
const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه']
const TEENS = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده']
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود']
const HUNDREDS = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد']
const SCALES = ['', ' هزار', ' میلیون', ' میلیارد', ' هزار میلیارد', ' میلیون میلیارد']

// تبدیل سه‌رقمی به حروف
function threeDigitsToWords(n: number): string {
  const parts: string[] = []
  const h = Math.floor(n / 100)
  const rest = n % 100
  if (h > 0) parts.push(HUNDREDS[h])
  if (rest >= 10 && rest < 20) {
    parts.push(TEENS[rest - 10])
  } else {
    const t = Math.floor(rest / 10)
    const o = rest % 10
    if (t > 0) parts.push(TENS[t])
    if (o > 0) parts.push(ONES[o])
  }
  return parts.join(' و ')
}

// خروجی مانند: «دویست و پنجاه هزار تومان» — صفر → «صفر تومان»
export function amountToFaWords(amount: number | bigint): string {
  const n = typeof amount === 'bigint' ? Number(amount) : Math.floor(amount)
  if (!Number.isFinite(n) || n < 0 || n > 999_999_999_999_999) return '—'
  if (n === 0) return 'صفر تومان'
  const groups: number[] = []
  let rest = n
  while (rest > 0) {
    groups.push(rest % 1000)
    rest = Math.floor(rest / 1000)
  }
  const words: string[] = []
  // از گروه باارزش به کم‌ارزش
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]
    if (g === 0) continue
    // استثنای رایج فارسی: «هزار» تنها (نه «یک هزار»)
    if (i === 1 && g === 1) {
      words.push('هزار')
    } else {
      words.push(threeDigitsToWords(g) + SCALES[i])
    }
  }
  return words.join(' و ') + ' تومان'
}
