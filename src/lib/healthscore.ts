/*
  موتور نمرهٔ سلامت مالی جامع کارا (نسخهٔ ۱۸.۰ — نسل یازدهم چارت هوشمند)
  یک عدد ۰..۱۰۰ برای «سلامت کل کسب‌وکار» از ترکیب وزنی شش بُعد:
    نقدینگی، وصول مطالبات، معوقات، سودآوری، تمرکز درآمد و رشد.
  هر بُعد از بهترین منبع در دسترس محاسبه می‌شود؛ بُعدِ بی‌داده حذف و
  وزن باقی ابعاد نرمال می‌شود (هیچ بُعدی با حدس پر نمی‌شود).
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type HealthDimKey = 'cash' | 'collection' | 'overdue' | 'profit' | 'concentration' | 'growth'
export type HealthDimStatus = 'strong' | 'mid' | 'weak'
export type HealthScoreLevel = 'healthy' | 'watch' | 'critical'

export type HealthDimension = {
  key: HealthDimKey
  label: string
  score: number
  weight: number
  status: HealthDimStatus
}

export type HealthScoreResult = {
  score: number
  level: HealthScoreLevel
  dimensions: HealthDimension[]
  strengths: string[]
  weaknesses: string[]
  narrative: string[]
}

export type HealthScoreInput = {
  /** سطح شبیه‌سازی تراز نقدینگی ۹۰ روزه (نسل دهم) — بهترین منبع بُعد نقدینگی */
  liquidityLevel?: 'healthy' | 'watch' | 'critical' | null
  liquidityNegativeDays?: number | null
  /** دوام نقدینگی بر حسب ماه (نسل هفتم) — فالبک بُعد نقدینگی */
  runwayMonths?: number | null
  /** نرخ وصول درصدی ۱۲ ماهه */
  collectionRatePct?: number | null
  /** میانگین روز وصول — فالبک بُعد وصول */
  avgDaysToPay?: number | null
  /** سهم مطالبات سررسیدگذشته از ماندهٔ باز (درصد ۰..۱۰۰) */
  overdueSharePct?: number | null
  /** حاشیه سود ۱۲ ماهه (درصد — می‌تواند منفی باشد) */
  profitMarginPct?: number | null
  /** ضریب جینی تمرکز درآمد ۰..۱ (نسل نهم) — بهترین منبع بُعد تمرکز */
  gini?: number | null
  /** سهم بزرگ‌ترین مشتری (درصد) — فالبک بُعد تمرکز */
  top1SharePct?: number | null
  /** تغییر درصدی پرداخت دورهٔ اخیر */
  paidDeltaPct?: number | null
}

export const HEALTH_DIM_LABELS: Record<HealthDimKey, string> = {
  cash: 'نقدینگی',
  collection: 'وصول مطالبات',
  overdue: 'معوقات',
  profit: 'سودآوری',
  concentration: 'تمرکز درآمد',
  growth: 'رشد فروش',
}

// وزن هر بُعد — جمع ۱.۰۰
const DIM_WEIGHTS: Record<HealthDimKey, number> = {
  cash: 0.25,
  collection: 0.2,
  overdue: 0.15,
  profit: 0.15,
  growth: 0.15,
  concentration: 0.1,
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

// ─── امتیاز بُعد نقدینگی از بهترین منبع در دسترس ───
function cashScore(input: HealthScoreInput): number | null {
  if (input.liquidityLevel) {
    let base = input.liquidityLevel === 'healthy' ? 100 : input.liquidityLevel === 'watch' ? 55 : 20
    if (input.liquidityNegativeDays && input.liquidityNegativeDays > 0) {
      base -= Math.min(35, input.liquidityNegativeDays * 2) // جریمه ملایم روزهای منفی — کف کاهش ۳۵
    }
    return clamp(Math.round(base), 5, 100)
  }
  if (input.runwayMonths !== null && input.runwayMonths !== undefined && Number.isFinite(input.runwayMonths)) {
    const m = input.runwayMonths
    return m >= 6 ? 100 : m >= 3 ? 65 : m >= 1 ? 35 : m > 0 ? 15 : 10
  }
  return null
}

// ─── امتیاز بُعد وصول از نرخ وصول یا میانگین روز وصول ───
function collectionScore(input: HealthScoreInput): number | null {
  if (input.collectionRatePct !== null && input.collectionRatePct !== undefined && Number.isFinite(input.collectionRatePct)) {
    return clamp(Math.round(input.collectionRatePct), 0, 100)
  }
  if (input.avgDaysToPay !== null && input.avgDaysToPay !== undefined && Number.isFinite(input.avgDaysToPay)) {
    const d = input.avgDaysToPay
    return d <= 15 ? 90 : d <= 30 ? 75 : d <= 45 ? 55 : d <= 60 ? 35 : 15
  }
  return null
}

// ─── امتیاز بُعد معوقات — سهم معوق از ماندهٔ باز، هر ۵۰٪ سهم نمره را نصف می‌کند ───
function overdueScore(input: HealthScoreInput): number | null {
  if (input.overdueSharePct === null || input.overdueSharePct === undefined || !Number.isFinite(input.overdueSharePct)) return null
  return clamp(Math.round(100 - Math.min(100, Math.max(0, input.overdueSharePct) * 2)), 0, 100)
}

// ─── امتیاز بُعد سودآوری — حاشیهٔ ۳۰٪+ کامل، صفر = ۴۰، منفی با جریمهٔ ۱.۵ برابر ───
function profitScore(input: HealthScoreInput): number | null {
  if (input.profitMarginPct === null || input.profitMarginPct === undefined || !Number.isFinite(input.profitMarginPct)) return null
  const m = input.profitMarginPct
  if (m >= 30) return 100
  if (m >= 0) return clamp(Math.round(40 + m * 2), 40, 100)
  return clamp(Math.round(100 - Math.abs(m) * 1.5), 5, 99)
}

// ─── امتیاز بُعد تمرکز از جینی یا سهم مشتری نخست ───
function concentrationScore(input: HealthScoreInput): number | null {
  if (input.gini !== null && input.gini !== undefined && Number.isFinite(input.gini)) {
    return clamp(Math.round((1 - clamp(input.gini, 0, 1)) * 100), 0, 100)
  }
  if (input.top1SharePct !== null && input.top1SharePct !== undefined && Number.isFinite(input.top1SharePct)) {
    const s = Math.max(0, Math.min(100, input.top1SharePct))
    return s >= 80 ? 10 : s >= 60 ? 35 : s >= 45 ? 60 : 90
  }
  return null
}

// ─── امتیاز بُعد رشد — مرجع خنثی ۶۰؛ هر ٪ تغییر ۴ نمره ───
function growthScore(input: HealthScoreInput): number | null {
  if (input.paidDeltaPct === null || input.paidDeltaPct === undefined || !Number.isFinite(input.paidDeltaPct)) return null
  return clamp(Math.round(60 + input.paidDeltaPct * 4), 0, 100)
}

/**
 * نمرهٔ سلامت مالی جامع — اگر هیچ بُعدی قابل محاسبه نبود null
 * (خروجی null یعنی «هنوز داده کافی نیست»، نه صفر).
 */
export function buildFinancialHealth(input: HealthScoreInput): HealthScoreResult | null {
  const dims: HealthDimension[] = []
  const push = (key: HealthDimKey, score: number | null) => {
    if (score === null || !Number.isFinite(score)) return
    dims.push({ key, label: HEALTH_DIM_LABELS[key], score: clamp(Math.round(score), 0, 100), weight: DIM_WEIGHTS[key], status: score >= 70 ? 'strong' : score >= 45 ? 'mid' : 'weak' })
  }
  push('cash', cashScore(input))
  push('collection', collectionScore(input))
  push('overdue', overdueScore(input))
  push('profit', profitScore(input))
  push('concentration', concentrationScore(input))
  push('growth', growthScore(input))

  if (dims.length === 0) return null

  const weightSum = dims.reduce((a, d) => a + d.weight, 0)
  const score = Math.round(dims.reduce((a, d) => a + d.score * d.weight, 0) / weightSum)
  const level: HealthScoreLevel = score >= 70 ? 'healthy' : score >= 45 ? 'watch' : 'critical'

  const strengths = dims.filter((d) => d.status === 'strong').map((d) => d.label)
  const weaknesses = dims.filter((d) => d.status === 'weak').map((d) => d.label)

  const fa = (v: number) => v.toLocaleString('fa-IR')
  const narrative: string[] = []
  narrative.push(
    level === 'healthy'
      ? `سلامت مالی سازمان ${fa(score)} از ۱۰۰ است — وضعیت کلی پایدار و قابل تکیه.`
      : level === 'watch'
        ? `سلامت مالی سازمان ${fa(score)} از ۱۰۰ است — در ناحیهٔ مراقبت؛ ابعاد ضعیف را اولویت‌دار بهبود دهید.`
        : `سلامت مالی سازمان ${fa(score)} از ۱۰۰ است — وضعیت بحرانی؛ اقدام فوری در ابعاد ضعیف لازم است.`,
  )
  narrative.push(
    strengths.length > 0
      ? `نقاط قوت: ${strengths.join('، ')}.`
      : 'هیچ بُعدی در ناحیهٔ قوت نیست — تمرکز بر ساخت پایهٔ مالی توصیه می‌شود.',
  )
  narrative.push(
    weaknesses.length > 0
      ? `ابعاد ضعیف: ${weaknesses.join('، ')} — کارت‌های مرتبط داشبورد برای هر بُعد در دسترس است.`
      : 'هیچ بُعدی در ناحیهٔ ضعف نیست — ادامهٔ مسیر جاری با پایش منظم.',
  )

  return { score, level, dimensions: dims, strengths, weaknesses, narrative }
}
