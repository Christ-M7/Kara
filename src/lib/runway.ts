/*
  دوام نقدینگی کارا (نسخه ۱۴.۰) — موتور محض ماه‌های پوشش هزینه
  موجودی کیف پول در برابر میانگین هزینهٔ ماهانهٔ پنجره ۱۲ ماهه:
  چند ماه سازمان می‌تواند با نقدینگی فعلی هزینهٔ جاری را تاب بیاورد؟
  سطوح: سالم (≥۳ ماه)، مراقبت (۱ تا ۳ ماه)، بحرانی (<۱ ماه).
  در نبود هزینهٔ ثبت‌شده، پوشش بی‌معناست → months = null و وضعیت سالم.
  کاملاً قطعی و بدون شبکه — قابل تست در هارنس.
*/

export type RunwayResult = {
  walletBalance: number
  avgMonthlyExpense: number
  /** ماه‌های پوشش نقدینگی — null یعنی هزینه‌ای ثبت نشده */
  months: number | null
  level: 'healthy' | 'watch' | 'critical'
  narrative: string
}

const fa = (v: number) => v.toLocaleString('fa-IR')
const faC = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

export function buildRunway(walletBalance: number, monthlyExpenseTotals: number[]): RunwayResult {
  const withData = monthlyExpenseTotals.filter((v) => Number.isFinite(v) && v > 0)
  const sum = withData.reduce((a, v) => a + v, 0)
  const avg = withData.length > 0 ? Math.round(sum / withData.length) : 0
  const months = avg > 0 ? Math.round((walletBalance / avg) * 10) / 10 : null
  const level: RunwayResult['level'] = months === null ? 'healthy' : months >= 3 ? 'healthy' : months >= 1 ? 'watch' : 'critical'

  let narrative: string
  if (months === null) {
    narrative = 'هزینهٔ ماهانه‌ای ثبت نشده — با ثبت هزینه‌ها، دوام نقدینگی محاسبه می‌شود.'
  } else if (level === 'healthy') {
    narrative = `نقدینگی فعلی (${faC(walletBalance)} تومان) ${fa(months)} ماه هزینهٔ میانگین (${faC(avg)} تومان) را پوشش می‌دهد — وضعیت سالم است.`
  } else if (level === 'watch') {
    narrative = `پوشش نقدینگی فقط ${fa(months)} ماه است — یا هزینه‌ها را کسر کنید یا ورودی نقدی را با وصول مطالبات بالا ببرید.`
  } else {
    narrative = `پوشش نقدینگی زیر یک ماه است (${faC(walletBalance)} در برابر میانگین ${faC(avg)}) — اقدام فوری وصول و کنترل هزینه لازم است.`
  }

  return { walletBalance, avgMonthlyExpense: avg, months, level, narrative }
}
