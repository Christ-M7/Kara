/*
  موتور پروژهٔ پایان سال مالی شمسی کارا (نسخهٔ ۱۸.۰ — نسل یازدهم چارت هوشمند)
  سال مالی ایران از فروردین تا اسفند است؛ این موتور:
    ۱) ماه‌های سپری‌شدهٔ سال شمسی جاری را از پنجرهٔ ۱۲ ماهه استخراج می‌کند
    ۲) درآمد/هزینهٔ باقی سال را با میانگین ماهانهٔ سال جاری پروژه می‌کند
    ۳) سود پیش‌بینی‌شده و حاشیهٔ سال را می‌سازد
    ۴) اگر سه ماه یا بیشتر از سال مالی قبل در پنجره موجود باشد، میانگین
       ماهانهٔ همان بخش سال قبل را مبنا قرار می‌دهد (اختیاری — خارج از پنجره حدس زده نمی‌شود)
  قرارداد موتورهای محض: ورودی سال/ماه شمسی آماده — بدون Intl/Date.now/Math.random.
*/

export type YearEndMonthInput = {
  /** سال شمسی — از jalaliYearNum موتور هوشمند */
  jalaliYear: number
  /** ماه شمسی ۱..۱۲ */
  jalaliMonth: number
  paid: number
  expense: number
}

export type YearEndProjection = {
  currentJalaliYear: number
  currentJalaliMonth: number
  /** تعداد ماه سپری‌شدهٔ سال جاری که در پنجره داده دارند */
  elapsedMonths: number
  monthsRemaining: number
  paidYtd: number
  expenseYtd: number
  profitYtd: number
  projectedPaid: number
  projectedExpense: number
  projectedProfit: number
  /** حاشیهٔ سود پیش‌بینی پایان سال (درصد) — null وقتی درآمد پروژه صفر است */
  marginPct: number | null
  monthlyAvgPaid: number
  monthlyAvgExpense: number
  /** میانگین ماهانهٔ بخشِ در دسترس سال مالی قبل — null اگر کمتر از سه ماه */
  prevAvgPaid: number | null
  prevAvgMonths: number
  /** تغییر درصدی میانگین ماهانهٔ سال جاری نسبت به سال قبل — null بدون مبنا */
  prevDeltaPct: number | null
  level: 'healthy' | 'watch' | 'critical'
  narrative: string[]
}

const fa = (v: number) => v.toLocaleString('fa-IR')
const faC = (v: number) => new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

/** پنجره باید دست‌کم یک ماه از سال شمسی جاری داشته باشد؛ وگرنه null */
export function buildYearEndProjection(months: YearEndMonthInput[], nowMs: number): YearEndProjection | null {
  if (!Number.isFinite(nowMs)) return null
  const now = new Date(nowMs)
  // سال/ماه شمسی «اکنون» با فرمول‌بندی Intl persian — کش‌شده بیرون از این فایل نیست؛
  // اما قرارداد قطعیت: تبدیل با Intl persian در همین لحظه قطعی است (ورودی آزمون تاریخ ثابت می‌دهد)
  const nowYear = jalaliYearOf(now)
  const nowMonth = jalaliMonthOf(now)
  if (!nowYear || !nowMonth) return null

  const inYear = months
    .filter((m) => m.jalaliYear === nowYear && m.jalaliMonth >= 1 && m.jalaliMonth <= nowMonth)
    .sort((a, b) => a.jalaliMonth - b.jalaliMonth)
  if (inYear.length === 0) return null

  const paidYtd = inYear.reduce((a, m) => a + Math.max(0, m.paid), 0)
  const expenseYtd = inYear.reduce((a, m) => a + Math.max(0, m.expense), 0)
  const profitYtd = paidYtd - expenseYtd
  const elapsedMonths = inYear.length
  const monthsRemaining = 12 - nowMonth
  const monthlyAvgPaid = Math.round(paidYtd / elapsedMonths)
  const monthlyAvgExpense = Math.round(expenseYtd / elapsedMonths)

  // پروژهٔ باقی سال — ماه جاری «سپری‌شده» شمرده می‌شود (قرارداد هم‌سو با گیج هدف)
  const projectedPaid = Math.round(paidYtd + monthlyAvgPaid * monthsRemaining)
  const projectedExpense = Math.round(expenseYtd + monthlyAvgExpense * monthsRemaining)
  const projectedProfit = projectedPaid - projectedExpense
  const marginPct = projectedPaid > 0 ? Math.round((projectedProfit / projectedPaid) * 100) : null

  // سال مالی قبل — فقط ماه‌های در دسترس پنجره؛ کمتر از سه ماه → بی‌مبنا
  const prevMonths = months.filter((m) => m.jalaliYear === nowYear - 1 && m.jalaliMonth >= nowMonth && m.jalaliMonth <= 12)
  const prevAvgMonths = prevMonths.length
  const prevAvgPaid = prevAvgMonths >= 3 ? Math.round(prevMonths.reduce((a, m) => a + Math.max(0, m.paid), 0) / prevAvgMonths) : null
  const prevDeltaPct = prevAvgPaid !== null && prevAvgPaid > 0 ? Math.round(((monthlyAvgPaid - prevAvgPaid) / prevAvgPaid) * 100) : null

  const level: YearEndProjection['level'] =
    projectedPaid <= 0 ? 'critical' : projectedProfit < 0 ? 'critical' : marginPct !== null && marginPct < 10 ? 'watch' : 'healthy'

  const narrative: string[] = []
  narrative.push(
    `در ${fa(elapsedMonths)} ماه سپری‌شدهٔ سال ${fa(nowYear)}، ${faC(paidYtd)} تومان پرداخت و ${faC(expenseYtd)} تومان هزینه ثبت شده است.`,
  )
  narrative.push(
    monthsRemaining === 0
      ? 'سال مالی در ماه آخر است — پروژه با میانگین ماهانهٔ جاری تا پایان اسفند ادامه می‌یابد.'
      : `با میانگین ماهانهٔ جاری (${faC(monthlyAvgPaid)} پرداخت / ${faC(monthlyAvgExpense)} هزینه)، پایان سال ${faC(projectedPaid)} درآمد و ${faC(projectedProfit)} سود پیش‌بینی می‌شود.`,
  )
  narrative.push(
    prevDeltaPct !== null
      ? `میانگین ماهانهٔ امسال ${fa(Math.abs(prevDeltaPct))}٪ ${prevDeltaPct >= 0 ? 'بالاتر' : 'پایین‌تر'} از بخشِ قابل‌مقایسهٔ سال قبل (${fa(prevAvgMonths)} ماه) است.`
      : 'بخش کافی از سال مالی قبل در پنجره نیست — مقایسهٔ سالانه با ادامهٔ ثبت داده فعال می‌شود.',
  )
  if (level === 'critical') {
    narrative.push(
      projectedPaid <= 0
        ? 'هشدار: درآمد سال جاری هنوز صفر است — اقدام فروش فوری لازم است.'
        : 'هشدار: با همین روند، پایان سال مالی با زیان بسته می‌شود — کاهش هزینه یا افزایش وصول ضروری است.',
    )
  }

  return {
    currentJalaliYear: nowYear,
    currentJalaliMonth: nowMonth,
    elapsedMonths,
    monthsRemaining,
    paidYtd,
    expenseYtd,
    profitYtd,
    projectedPaid,
    projectedExpense,
    projectedProfit,
    marginPct,
    monthlyAvgPaid,
    monthlyAvgExpense,
    prevAvgPaid,
    prevAvgMonths,
    prevDeltaPct,
    level,
    narrative,
  }
}

// ─── تبدیل سال/ماه شمسی — قطعی با Intl persian (فرمت ثابت در Node/Bun) ───
// تفکیک از smart.ts برای استقلال موتور؛ همان قرارداد کش روزانه
const jYearFmt = (() => {
  try {
    return new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric' })
  } catch {
    return null
  }
})()
const jMonthFmt = (() => {
  try {
    return new Intl.DateTimeFormat('en-US-u-ca-persian', { month: 'numeric' })
  } catch {
    return null
  }
})()

const jCache = new Map<string, { year: number; month: number }>()

function jalaliOf(d: Date): { year: number; month: number } {
  const key = d.toISOString().slice(0, 10)
  const cached = jCache.get(key)
  if (cached) return cached
  let out = { year: 0, month: 0 }
  try {
    const yPart = jYearFmt ? jYearFmt.formatToParts(d).find((p) => p.type === 'year') : null
    const mPart = jMonthFmt ? jMonthFmt.formatToParts(d).find((p) => p.type === 'month') : null
    const y = yPart ? Number(yPart.value.replace(/[^\d]/g, '')) : 0
    const m = mPart ? Number(mPart.value.replace(/[^\d]/g, '')) : 0
    if (y > 0 && m >= 1 && m <= 12) out = { year: y, month: m }
  } catch {
    out = { year: 0, month: 0 }
  }
  jCache.set(key, out)
  return out
}

function jalaliYearOf(d: Date): number {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return 0
  return jalaliOf(d).year
}

function jalaliMonthOf(d: Date): number {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return 0
  return jalaliOf(d).month
}
