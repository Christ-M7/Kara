/*
  موتور ریتم پرداخت مشتریان کارا (نسخه ۱۵.۰ — نسل هشتم چارت هوشمند)
  «هوش رفتاری مشتری»: از فاصلهٔ میانهٔ پرداخت‌های هر مشتری، زمان پرداخت بعدی
  پیش‌بینی می‌شود و نسبت به امروز وضعیت‌بندی می‌گردد:
    due_soon  — پرداخت بعدی تا ۷ روز آینده پیش‌بینی می‌شود
    on_track  — در ریتم طبیعی (تا ۹۰ روز دیگر)
    late      — زمان پرداخت مورد انتظار گذشته و دیرکرد دارد
    unknown   — کمتر از دو پرداخت؛ الگوی رفتاری هنوز شکل نگرفته
  قرارداد: فقط پرداخت‌های واقعی (PAID با paidAt) در پنجرهٔ ۱۲ ماهه؛
  فاصله‌های خارج از بازهٔ ۰ تا ۱۲۰ روز از الگو حذف می‌شوند (نویزگیری).
*/

export type RhythmCustomerInput = { id: string; name: string; total: number; paidTimesMs: number[] }

export type PaymentRhythmRow = {
  id: string
  name: string
  paidCount: number
  total: number
  medianIntervalDays: number | null
  /** چند روز از آخرین پرداخت گذشته — همیشه ≥ ۰ */
  lastPaidDaysAgo: number
  /** روز تا پرداخت بعدی پیش‌بینی‌شده — منفی یعنی از انتظار گذشته */
  predictedInDays: number | null
  status: 'due_soon' | 'on_track' | 'late' | 'unknown'
}

export type PaymentRhythm = {
  rows: PaymentRhythmRow[]
  narrative: string[]
} | null

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_INTERVAL_DAYS = 120
const DUE_SOON_DAYS = 7
const ON_TRACK_DAYS = 90
const faNum = (v: number) => v.toLocaleString('fa-IR')

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2)
}

/**
 * ساخت ریتم پرداخت برترین مشتریان.
 * ورودی: مشتریان برتر (بر اساس جمع پرداخت) با آرایهٔ زمان‌های پرداخت صعودی.
 */
export function buildPaymentRhythm(customers: RhythmCustomerInput[], now: Date, topN = 8): PaymentRhythm | null {
  const nowMs = now.getTime()
  const valid = customers.filter((c) => Array.isArray(c.paidTimesMs) && c.paidTimesMs.length > 0)
  if (valid.length === 0) return null

  const rows: PaymentRhythmRow[] = [...valid]
    .sort((a, b) => b.total - a.total)
    .slice(0, Math.max(1, Math.min(12, topN)))
    .map((c) => {
      const times = [...c.paidTimesMs].sort((a, b) => a - b)
      const diffs: number[] = []
      for (let i = 1; i < times.length; i++) {
        const d = Math.round((times[i] - times[i - 1]) / DAY_MS)
        if (d >= 0 && d <= MAX_INTERVAL_DAYS) diffs.push(d)
      }
      const medianInterval = median(diffs)
      const lastMs = times[times.length - 1]
      const lastPaidDaysAgo = Math.max(0, Math.round((nowMs - lastMs) / DAY_MS))
      let predictedInDays: number | null = null
      let status: PaymentRhythmRow['status'] = 'unknown'
      if (medianInterval !== null) {
        const predictedMs = lastMs + medianInterval * DAY_MS
        predictedInDays = Math.round((predictedMs - nowMs) / DAY_MS)
        if (predictedInDays < 0) status = 'late'
        else if (predictedInDays <= DUE_SOON_DAYS) status = 'due_soon'
        else if (predictedInDays <= ON_TRACK_DAYS) status = 'on_track'
        else status = 'on_track'
      }
      return {
        id: c.id,
        name: c.name,
        paidCount: times.length,
        total: Math.round(c.total),
        medianIntervalDays: medianInterval,
        lastPaidDaysAgo,
        predictedInDays,
        status,
      }
    })

  const dueSoon = rows.filter((r) => r.status === 'due_soon')
  const late = rows.filter((r) => r.status === 'late')
  const known = rows.filter((r) => r.predictedInDays !== null)

  const narrative: string[] = []
  if (dueSoon.length > 0) {
    const first = [...dueSoon].sort((a, b) => (a.predictedInDays ?? 999) - (b.predictedInDays ?? 999))[0]
    narrative.push(`${faNum(dueSoon.length)} مشتری کلیدی تا ۷ روز آینده در نقطهٔ پرداخت مورد انتظارند — «${first.name}» زودترین (${faNum(first.predictedInDays ?? 0)} روز دیگر)`)
  } else {
    narrative.push('در ۷ روز آینده هیچ پرداخت مورد انتظاری برای مشتریان کلیدی پیش‌بینی نمی‌شود')
  }
  if (late.length > 0) {
    const worst = [...late].sort((a, b) => (a.predictedInDays ?? 0) - (b.predictedInDays ?? 0))[0]
    narrative.push(`${faNum(late.length)} مشتری از ریتم پرداخت عقب افتاده‌اند — «${worst.name}» ${faNum(Math.abs(worst.predictedInDays ?? 0))} روز از زمان مورد انتظار گذشته است؛ یادآوری امروز مؤثرترین اقدام است`)
  }
  if (known.length > 0) {
    const avgInterval = Math.round(known.reduce((a, r) => a + (r.medianIntervalDays ?? 0), 0) / known.length)
    narrative.push(`میانهٔ فاصلهٔ پرداخت برترین مشتریان حدود ${faNum(avgInterval)} روز است — برنامه‌ریزی وصول را روی این ریتم بچینید`)
  }

  return { rows, narrative }
}
