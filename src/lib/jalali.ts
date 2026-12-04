// ابزارهای ماه‌بندی شمسی — مشترک بین گزارش مالیات ارزش افزوده، سود و زیان و UI (دلتا ۵.۰-۳/۴)
// قرارداد کلید ماه: YYYY-MM میلادی (مرز ماه‌ها UTC)؛ برچسب‌ها با تقویم هجری شمسی.
// این قرارداد با گزارش تحلیلی (دلتا ۴.۰-۵) و آستانه‌های Citus آینده هم‌خوان است.

export const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export type MonthWindow = { key: string; start: Date; end: Date; label: string }

function jalaliMonthLabel(d: Date): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', year: 'numeric' }).format(d)
  } catch {
    return d.toISOString().slice(0, 7)
  }
}

// پنجره [start, end) یک ماه مشخص — کلید نامعتبر → null (شکست سخت در اعتبارسنجی)
export function monthWindow(key: string | null | undefined): MonthWindow | null {
  if (!key || !MONTH_KEY_RE.test(key)) return null
  const [y, m] = key.split('-').map(Number)
  const start = new Date(Date.UTC(y, m - 1, 1))
  const end = new Date(Date.UTC(y, m, 1))
  return { key, start, end, label: jalaliMonthLabel(start) }
}

// فهرست ۱۲ ماه اخیر (قدیمی → جدید) — برای انتخاب‌گر دوره در UI
export function last12Months(now = new Date()): MonthWindow[] {
  const out: MonthWindow[] = []
  for (let i = 11; i >= 0; i--) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    const key = start.toISOString().slice(0, 7)
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))
    out.push({ key, start, end, label: jalaliMonthLabel(start) })
  }
  return out
}
