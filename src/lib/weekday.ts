/*
  موتور ریتم هفتگی کارا (نسخه ۱۶.۰ — نسل نهم چارت هوشمند) — کاملاً قطعی و بدون شبکه
  ورودی: انباشتگر روزهای هفته پرداخت/صدور از موتور داده نمودارها.
  قرارداد اندیس: ۰ = شنبه … ۶ = جمعه (هم‌سو با تقویم فعالیت نسخه ۱۱.۰).
  خروجی: ستون‌های هفتگی پرداخت/صدور + داغ‌ترین و کم‌تحرک‌ترین روز + سهم آخر هفته.
  قرارداد همان موتورهای دیگر: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type WeekdayDay = {
  dow: number
  label: string
  paidTotal: number
  paidCount: number
  issuedTotal: number
}

export type WeekdayPeak = { dow: number; label: string; paidTotal: number }

export type WeekdayRhythmResult = {
  days: WeekdayDay[]
  /** داغ‌ترین روز هفته بر جمع پرداخت — null یعنی پرداختی نیست */
  peak: WeekdayPeak | null
  /** کم‌تحرک‌ترین روز فعال — فقط با حداقل دو روز فعال معنا دارد */
  quiet: WeekdayPeak | null
  /** چند روز از هفته پرداخت ثبت شده */
  activeDays: number
  /** سهم پنجشنبه و جمعه از کل پرداخت (درصد) */
  weekendSharePct: number
  narrative: string[]
}

const WEEKDAY_LABELS_FA = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'] as const

const fa = (v: number) => v.toLocaleString('fa-IR')
const faC = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

/** اندیس روز شمسی هفته از تاریخ — شنبه = ۰ … جمعه = ۶ (getUTCDay: یکشنبه = ۰ … شنبه = ۶) */
export function persianWeekdayIndex(d: Date): number {
  return (d.getUTCDay() + 1) % 7
}

/**
 * ساخت ریتم هفتگی از انباشتگرهای هفت‌خانه‌ای.
 * آرایه‌های کوتاه با صفر کامل می‌شوند (سازگاری با قراردادهای قبلی).
 * هیچ پرداختی در تاریخچه → null.
 */
export function buildWeekdayRhythm(
  paidTotals: number[],
  paidCounts: number[],
  issuedTotals: number[],
): WeekdayRhythmResult | null {
  const pad7 = (arr: number[]): number[] => {
    const out = new Array(7).fill(0) as number[]
    for (let i = 0; i < 7; i++) {
      const v = Number(arr[i] ?? 0)
      out[i] = Number.isFinite(v) && v > 0 ? v : 0
    }
    return out
  }
  const totals = pad7(paidTotals)
  const counts = pad7(paidCounts)
  const issued = pad7(issuedTotals)

  const paidSum = totals.reduce((a, v) => a + v, 0)
  const activeDays = counts.filter((c) => c > 0).length
  if (paidSum <= 0 || activeDays === 0) return null

  const days: WeekdayDay[] = WEEKDAY_LABELS_FA.map((label, dow) => ({
    dow,
    label,
    paidTotal: totals[dow],
    paidCount: counts[dow],
    issuedTotal: issued[dow],
  }))

  // داغ‌ترین و کم‌تحرک‌ترین روز
  let peak: WeekdayPeak | null = null
  let quiet: WeekdayPeak | null = null
  for (const d of days) {
    if (d.paidTotal <= 0) continue
    if (peak === null || d.paidTotal > peak.paidTotal) peak = { dow: d.dow, label: d.label, paidTotal: d.paidTotal }
    if (quiet === null || d.paidTotal < quiet.paidTotal) quiet = { dow: d.dow, label: d.label, paidTotal: d.paidTotal }
  }
  // کم‌تحرک‌ترین روز فقط با حداقل دو روز فعال از «پیک» متمایز می‌شود
  if (quiet !== null && (activeDays < 2 || quiet.dow === peak?.dow)) quiet = null

  const weekendSharePct = Math.round(((totals[5] + totals[6]) / paidSum) * 100)

  const narrative: string[] = []
  if (peak) narrative.push(`داغ‌ترین روز هفته «${peak.label}» با ${faC(peak.paidTotal)} تومان پرداخت است.`)
  narrative.push(
    `پرداخت‌ها در ${fa(activeDays)} روز از هفته ثبت شده‌اند و سهم پنجشنبه/جمعه ${fa(weekendSharePct)}٪ است.`,
  )
  if (quiet) {
    narrative.push(`کم‌تحرک‌ترین روز فعال «${quiet.label}» است — زمان‌بندی یادآوری‌ها و لینک پرداخت را با این ریتم هم‌راستا کنید.`)
  } else if (activeDays === 1 && peak) {
    narrative.push('فعالیت پرداخت به یک روز هفته محدود است — تشویق پرداخت در روزهای دیگر، بار نقدینگی را پخش می‌کند.')
  }

  return { days, peak, quiet, activeDays, weekendSharePct, narrative }
}
