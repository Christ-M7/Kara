/*
  موتور قیف تبدیل پیش‌فاکتور کارا (نسخه ۱۵.۰ — نسل هشتم چارت هوشمند)
  پیش‌فاکتورها (QUOTE) نقطهٔ ورود چرخهٔ فروش‌اند؛ این موتور نرخ تبدیل به
  فاکتور واقعی، سرانهٔ روزهای تبدیل و ریتم ماهانهٔ آن را قطعی محاسبه می‌کند.
  تبدیل = هر فاکتور با convertedFromId غیرتهی؛ مبنای ماه = createdAt پیش‌فاکتور.
  خروجی کاملاً تکرارپذیر — بدون هیچ وابستگی شبکه یا مدل زبانی.
*/

export type QuoteInput = { createdAtMs: number }
export type ConvertedInput = { quoteCreatedAtMs: number | null; invoiceCreatedAtMs: number }

export type QuoteConversionMonth = { key: string; label: string; created: number; converted: number; pct: number | null }

export type QuoteConversion = {
  quotesTotal: number
  convertedTotal: number
  conversionPct: number | null
  /** میانهٔ روزهای فاصلهٔ ساخت پیش‌فاکتور تا تبدیل — null یعنی پیوند تاریخ در دسترس نیست */
  medianDaysToConvert: number | null
  monthly: QuoteConversionMonth[]
  narrative: string[]
}

const DAY_MS = 24 * 60 * 60 * 1000
const faNum = (v: number) => v.toLocaleString('fa-IR')

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2)
}

/**
 * ساخت قیف تبدیل پیش‌فاکتور.
 * months: پنجرهٔ ۱۲ ماههٔ مشترک موتور بصری (کلید YYYY-MM + برچسب شمسی).
 */
export function buildQuoteConversion(
  quotes: QuoteInput[],
  converted: ConvertedInput[],
  months: { key: string; label: string }[],
): QuoteConversion | null {
  const quotesTotal = quotes.length
  if (quotesTotal === 0) return null

  const monthIdx = new Map(months.map((m, i) => [m.key, i]))
  const created = new Array(months.length).fill(0) as number[]
  const convertedByMonth = new Array(months.length).fill(0) as number[]

  for (const q of quotes) {
    const key = new Date(q.createdAtMs).toISOString().slice(0, 7)
    const i = monthIdx.get(key)
    if (i !== undefined) created[i] += 1
  }

  const daysList: number[] = []
  let convertedTotal = 0
  for (const c of converted) {
    convertedTotal += 1
    if (c.quoteCreatedAtMs !== null) {
      const days = Math.round((c.invoiceCreatedAtMs - c.quoteCreatedAtMs) / DAY_MS)
      if (days >= 0 && days <= 365) daysList.push(days)
      const key = new Date(c.quoteCreatedAtMs).toISOString().slice(0, 7)
      const i = monthIdx.get(key)
      if (i !== undefined) convertedByMonth[i] += 1
    }
  }

  const monthly: QuoteConversionMonth[] = months.map((m, i) => ({
    key: m.key,
    label: m.label,
    created: created[i],
    converted: convertedByMonth[i],
    pct: created[i] > 0 ? Math.round((convertedByMonth[i] / created[i]) * 100) : null,
  }))

  const conversionPct = Math.round((convertedTotal / quotesTotal) * 100)
  const medianDays = median(daysList)

  const narrative: string[] = []
  narrative.push(
    `از ${faNum(quotesTotal)} پیش‌فاکتور ثبت‌شده، ${faNum(convertedTotal)} مورد (${faNum(conversionPct)}٪) به فاکتور واقعی تبدیل شده است`,
  )
  if (medianDays !== null) {
    narrative.push(
      medianDays <= 7
        ? `میانهٔ سرعت تبدیل ${faNum(medianDays)} روز است — چرخهٔ فروش چابک و منسجم است`
        : `میانهٔ سرعت تبدیل ${faNum(medianDays)} روز است — پیگیری زودهنگام پیش‌فاکتورها این عدد را کوتاه می‌کند`,
    )
  }
  // بهترین ماه تبدیل — فقط ماه‌هایی که حداقل ۲ پیش‌فاکتور دارند
  const bestMonth = monthly
    .filter((m) => m.created >= 2)
    .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))[0]
  if (bestMonth) {
    narrative.push(`بهترین ماه تبدیل: «${bestMonth.label}» با نرخ ${faNum(bestMonth.pct ?? 0)}٪ (${faNum(bestMonth.converted)} از ${faNum(bestMonth.created)})`)
  }
  if (convertedTotal === 0) {
    narrative.push('هنوز هیچ پیش‌فاکتوری تبدیل نشده — دکمهٔ «تبدیل به فاکتور» در فهرست پیش‌فاکتورها مسیر فروش را می‌بندد')
  }

  return { quotesTotal, convertedTotal, conversionPct, medianDaysToConvert: medianDays, monthly, narrative }
}
