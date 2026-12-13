/*
  موتور عملکرد سه‌ماههٔ شمسی کارا (نسخه ۱۷.۰ — نسل دهم چارت هوشمند)
  تجمیع پنجرهٔ ۱۲ ماهه بر سه‌ماهه‌های تقویم شمسی (بهار/تابستان/پاییز/زمستان):
    هر گروه = ماه‌های پیوسته با اندیس فصل یکسان؛ گروه اول و آخر ممکن است نیمه باشند
    (پنجره غلتان ۱۲ ماهه همیشه از میانه فصل شروع/تمام می‌شود).
  خروجی: پرداخت/صدور/هزینه/سود هر سه‌ماهه + درصد تغییر نسبت به دورهٔ قبل +
  بهترین دوره + روند دو دورهٔ کامل آخر (improving/declining/stable با مرز ±۳٪).
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type QuarterMonthInput = {
  label: string
  /** شماره ماه شمسی ۱..۱۲ */
  jalaliMonth: number
  paid: number
  issued: number
  expense: number
}

export type QuarterRow = {
  label: string
  /** تعداد ماه در این گروه — کمتر از ۳ یعنی نیمه */
  monthsCount: number
  paid: number
  issued: number
  expense: number
  profit: number
  /** درصد تغییر پرداخت نسبت به سه‌ماههٔ قبلی — null برای گروه اول */
  deltaPct: number | null
  partial: boolean
}

export type QuarterTrend = 'improving' | 'declining' | 'stable'

export type QuarterlyResult = {
  quarters: QuarterRow[]
  best: { label: string; paid: number } | null
  trend: QuarterTrend
  /** درصد تغییر دو دورهٔ کامل آخر — مبنای روند */
  trendDeltaPct: number | null
  narrative: string[]
}

const fa = (v: number) => v.toLocaleString('fa-IR')
const faCompact = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

export const QUARTER_SEASON_FA: Record<number, string> = {
  1: 'بهار',
  2: 'تابستان',
  3: 'پاییز',
  4: 'زمستان',
}

const TREND_FLAT_PCT = 3

/**
 * تجمیع ماه‌های پیوستهٔ پنجره بر سه‌ماههٔ شمسی.
 * کمتر از دو ماه ورودی → null (تحلیل بی‌معنا).
 */
export function buildQuarterlyPerformance(months: QuarterMonthInput[]): QuarterlyResult | null {
  const rows = months.filter((m) => Number.isFinite(m.jalaliMonth) && m.jalaliMonth >= 1 && m.jalaliMonth <= 12)
  if (rows.length < 2) return null

  const quarters: QuarterRow[] = []
  let currentSeason = Math.ceil(rows[0].jalaliMonth / 3)
  let acc = { label: QUARTER_SEASON_FA[currentSeason], monthsCount: 0, paid: 0, issued: 0, expense: 0 }

  const flush = () => {
    quarters.push({
      label: acc.label,
      monthsCount: acc.monthsCount,
      paid: acc.paid,
      issued: acc.issued,
      expense: acc.expense,
      profit: acc.paid - acc.expense,
      deltaPct: null,
      partial: acc.monthsCount < 3,
    })
  }

  for (const m of rows) {
    const season = Math.ceil(m.jalaliMonth / 3)
    if (season !== currentSeason) {
      flush()
      currentSeason = season
      acc = { label: QUARTER_SEASON_FA[season], monthsCount: 0, paid: 0, issued: 0, expense: 0 }
    }
    acc.monthsCount += 1
    acc.paid += m.paid
    acc.issued += m.issued
    acc.expense += m.expense
  }
  flush()

  // درصد تغییر هر دوره نسبت به قبلی
  let prevPaid: number | null = null
  for (const q of quarters) {
    q.deltaPct =
      prevPaid !== null && prevPaid > 0 ? Math.round(((q.paid - prevPaid) / prevPaid) * 100) : null
    prevPaid = q.paid
  }

  const bestRow = quarters.reduce<QuarterRow | null>(
    (acc2, q) => (acc2 === null || q.paid > acc2.paid ? q : acc2),
    null,
  )
  const best = bestRow && bestRow.paid > 0 ? { label: bestRow.label, paid: bestRow.paid } : null

  // روند بر دو دورهٔ کامل آخر
  const fullQuarters = quarters.filter((q) => !q.partial)
  let trend: QuarterTrend = 'stable'
  let trendDeltaPct: number | null = null
  if (fullQuarters.length >= 2) {
    const last = fullQuarters[fullQuarters.length - 1]
    const prev = fullQuarters[fullQuarters.length - 2]
    if (prev.paid > 0) {
      trendDeltaPct = Math.round(((last.paid - prev.paid) / prev.paid) * 100)
      trend = trendDeltaPct > TREND_FLAT_PCT ? 'improving' : trendDeltaPct < -TREND_FLAT_PCT ? 'declining' : 'stable'
    }
  }

  const narrative: string[] = []
  narrative.push(
    best
      ? `پنجرهٔ ۱۲ ماهه به ${fa(quarters.length)} دورهٔ سه‌ماهه تقسیم شد؛ بهترین دوره «${best.label}» با ${faCompact(best.paid)} تومان پرداخت است.`
      : `پنجرهٔ ۱۲ ماهه به ${fa(quarters.length)} دورهٔ سه‌ماهه تقسیم شد؛ هنوز پرداختی ثبت نشده است.`,
  )
  narrative.push(
    trendDeltaPct === null
      ? 'دو دورهٔ کامل برای سنجش روند در پنجره نیست — با ادامهٔ ثبت داده، مقایسهٔ سه‌ماهه‌ها فعال می‌شود.'
      : trend === 'improving'
        ? `آخرین دورهٔ کامل ${fa(trendDeltaPct)}٪ نسبت به دورهٔ قبل رشد کرده — مسیر فروش صعودی است.`
        : trend === 'declining'
          ? `آخرین دورهٔ کامل ${fa(Math.abs(trendDeltaPct))}٪ نسبت به دورهٔ قبل افت کرده — بازبینی خط لولهٔ فروش توصیه می‌شود.`
          : 'روند سه‌ماههٔ فروش پایدار است (تغییر کمتر از ۳٪).',
  )
  const lastFull = fullQuarters[fullQuarters.length - 1]
  if (lastFull && lastFull.paid > 0) {
    const marginPct = Math.round((lastFull.profit / lastFull.paid) * 100)
    narrative.push(
      `سود خالص دورهٔ کامل آخر «${lastFull.label}»: ${faCompact(lastFull.profit)} تومان با حاشیهٔ ${fa(marginPct)}٪.`,
    )
  }

  return { quarters, best, trend, trendDeltaPct, narrative }
}
