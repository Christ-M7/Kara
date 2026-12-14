/*
  موتور ریسک سوخت مطالبات کارا (نسخهٔ ۲۰.۰ — نسل سیزدهم چارت هوشمند)
  پاسخ به پرسش قطعی: «از سبد مطالبات باز، در بدبینانه‌ترین حالت چقدر سوخت می‌شود؟»
  مکمل سنی مطالبات (نسل اول — چه مقدار معوق داریم): این موتور وزن احتمال
  عدم‌وصول هر سنی را اعمال و زیان انتظاری + مشتریان پرریسک را برمی‌سازد.
  وزن‌ها قطعی و ثابت‌اند — پنجرهٔ سیاست اعتباری سازمان نیست؛ برچسب ریسک است.
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type BadDebtBucketKey = 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90plus'

export type BadDebtBucket = {
  key: BadDebtBucketKey
  label: string
  amount: number
  /** وزن زیان انتظاری سنی (درصد) */
  weightPct: number
  expectedLoss: number
}

export type BadDebtCustomer = {
  name: string
  /** جمع مطالبات باز مشتری */
  openAmount: number
  /** زیان انتظاری مشتری */
  expectedLoss: number
  /** سهم مشتری از کل زیان انتظاری (درصد) */
  sharePct: number
}

export type BadDebtLevel = 'healthy' | 'watch' | 'critical'

export type BadDebtResult = {
  buckets: BadDebtBucket[]
  openTotal: number
  expectedLoss: number
  /** نرخ سوخت انتظاری — زیان انتظاری ÷ ماندهٔ باز (درصد) */
  lossRatePct: number
  /** سه مشتری با بیشترین زیان انتظاری */
  riskyCustomers: BadDebtCustomer[]
  /** تعداد فاکتورهای پرمخاطره — سناری ۶۱ روز به بالا */
  riskyCount: number
  level: BadDebtLevel
  narrative: string[]
}

// وزن زیان انتظاری هر سنی — قطعی و ثابت (سیاست نمره‌گذاری اعتباری کارا)
export const BAD_DEBT_WEIGHTS: Record<BadDebtBucketKey, number> = {
  current: 5,
  d1_30: 15,
  d31_60: 35,
  d61_90: 60,
  d90plus: 85,
}

export const BAD_DEBT_BUCKETS_FA: Record<BadDebtBucketKey, string> = {
  current: 'جاری',
  d1_30: '۱ تا ۳۰ روز',
  d31_60: '۳۱ تا ۶۰ روز',
  d61_90: '۶۱ تا ۹۰ روز',
  d90plus: 'بیش از ۹۰ روز',
}

/**
 * برآورد سوخت مطالبات — حداقل یک فاکتور باز با ماندهٔ مثبت لازم است؛ وگرنه null.
 * هر ردیف یک فاکتور باز است با سنی محاسبه‌شده در موتور داده (همان سبد سنی مطالبات).
 */
export function buildBadDebtExposure(
  rows: { bucket: BadDebtBucketKey; total: number; customerName: string }[],
): BadDebtResult | null {
  const clean = rows.filter(
    (r) => r.bucket in BAD_DEBT_WEIGHTS && Number.isFinite(r.total) && r.total > 0 && typeof r.customerName === 'string' && r.customerName.trim() !== '',
  )
  if (clean.length === 0) return null

  const bucketAmount = new Map<BadDebtBucketKey, number>()
  const bucketCount = new Map<BadDebtBucketKey, number>()
  const byCustomer = new Map<string, { openAmount: number; expectedLoss: number }>()

  let openTotal = 0
  let expectedLoss = 0
  let riskyCount = 0

  for (const r of clean) {
    const total = r.total
    const w = BAD_DEBT_WEIGHTS[r.bucket]
    const loss = Math.round((total * w) / 100)
    openTotal += total
    expectedLoss += loss
    bucketAmount.set(r.bucket, (bucketAmount.get(r.bucket) ?? 0) + total)
    bucketCount.set(r.bucket, (bucketCount.get(r.bucket) ?? 0) + 1)
    if (r.bucket === 'd61_90' || r.bucket === 'd90plus') riskyCount += 1
    const row = byCustomer.get(r.customerName) ?? { openAmount: 0, expectedLoss: 0 }
    row.openAmount += total
    row.expectedLoss += loss
    byCustomer.set(r.customerName, row)
  }

  const buckets: BadDebtBucket[] = (Object.keys(BAD_DEBT_WEIGHTS) as BadDebtBucketKey[]).map((k) => ({
    key: k,
    label: BAD_DEBT_BUCKETS_FA[k],
    amount: bucketAmount.get(k) ?? 0,
    weightPct: BAD_DEBT_WEIGHTS[k],
    expectedLoss: Math.round(((bucketAmount.get(k) ?? 0) * BAD_DEBT_WEIGHTS[k]) / 100),
  }))

  const lossRatePct = openTotal > 0 ? Math.round((expectedLoss / openTotal) * 100) : 0
  const riskyCustomers: BadDebtCustomer[] = [...byCustomer.entries()]
    .map(([name, r]) => ({
      name,
      openAmount: Math.round(r.openAmount),
      expectedLoss: Math.round(r.expectedLoss),
      sharePct: expectedLoss > 0 ? Math.round((r.expectedLoss / expectedLoss) * 100) : 0,
    }))
    .sort((a, b) => b.expectedLoss - a.expectedLoss)
    .slice(0, 3)

  const level: BadDebtLevel = lossRatePct < 10 ? 'healthy' : lossRatePct < 25 ? 'watch' : 'critical'

  const fa = (v: number) => Math.round(v).toLocaleString('fa-IR')
  const faC = (v: number) => new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)
  const narrative: string[] = []
  narrative.push(
    level === 'healthy'
      ? `نرخ سوخت انتظاری سبد مطالبات ${fa(lossRatePct)}٪ است (${faC(expectedLoss)} تومان از ${faC(openTotal)}) — سبد در وضعیت سبک و وصول‌پذیر است.`
      : level === 'watch'
        ? `نرخ سوخت انتظاری ${fa(lossRatePct)}٪ است (${faC(expectedLoss)} تومان از ${faC(openTotal)}) — سنی‌های میانی سنگین‌تر شده‌اند؛ پیگیری زودهنگام پیش از کهنگی کامل لازم است.`
        : `نرخ سوخت انتظاری ${fa(lossRatePct)}٪ است (${faC(expectedLoss)} تومان از ${faC(openTotal)}) — بخش بزرگی از مطالبات در سناریوی بد از دست می‌رود؛ برنامهٔ وصول فوری یا مذاکره تسویه لازم است.`,
  )
  const heaviest = buckets.slice().sort((a, b) => b.expectedLoss - a.expectedLoss)[0]
  if (heaviest && heaviest.expectedLoss > 0) {
    narrative.push(`بیشترین زیان انتظاری در سنی «${heaviest.label}» با وزن ${fa(heaviest.weightPct)}٪ و ${faC(heaviest.expectedLoss)} تومان است؛ ${fa(riskyCount)} فاکتور در سناریوی ۶۱ روز به بالا پرمخاطره‌اند.`)
  }
  if (riskyCustomers.length > 0) {
    narrative.push(`پرریسک‌ترین طرف: «${riskyCustomers[0].name}» با ${faC(riskyCustomers[0].expectedLoss)} تومان زیان انتظاری (${fa(riskyCustomers[0].sharePct)}٪ از کل سوخت برآوردی).`)
  }

  return { buckets, openTotal: Math.round(openTotal), expectedLoss, lossRatePct, riskyCustomers, riskyCount, level, narrative }
}
