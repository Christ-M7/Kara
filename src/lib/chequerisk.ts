/*
  موتور ریسک چک‌های کارا (نسخه ۱۶.۰ — نسل نهم چارت هوشمند) — کاملاً قطعی و بدون شبکه
  ورودی: چک‌های در دست (IN_HAND) هر دو جهت + موجودی کیف پول.
  خروجی: مواجهه هر افق سررسید (معوق تا ۹۰+ روز) به‌تفکیک دریافتی/پرداختنی +
  نسبت پوشش (چک دریافتی + کیف پول ÷ چک پرداختنی) + بزرگ‌ترین مواجهه طرف حساب.
  قرارداد همان موتورهای دیگر: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type ChequeRiskCheque = {
  amount: number
  /** میلی‌ثانیه سررسید */
  dueMs: number
  direction: 'RECEIVED' | 'ISSUED'
  partyName: string | null
}

export type ChequeRiskHorizon = {
  key: string
  label: string
  received: number
  issued: number
  count: number
  /** تعداد چک پرداختنی از سررسید گذشته — فقط افق معوق */
  overdueIssued: number
}

export type ChequeRiskLevel = 'healthy' | 'watch' | 'critical'

export type ChequeRiskResult = {
  horizons: ChequeRiskHorizon[]
  totalReceived: number
  totalIssued: number
  /** درصد پوشش مواجهه پرداختنی با چک دریافتی + کیف پول — null یعنی چک پرداختنی وجود ندارد */
  coverRatioPct: number | null
  walletBalance: number
  /** بزرگ‌ترین مواجهه پرداختنی به‌تفکیک طرف حساب */
  topParty: { name: string; amount: number; count: number } | null
  level: ChequeRiskLevel
  narrative: string[]
}

const DAY_MS = 24 * 60 * 60 * 1000

// افق‌های سررسید — معوق (گذشته) تا ۹۰+ روز؛ مرز دقیق: امروز (۰) داخل «۰ تا ۷ روز»
const HORIZONS: { key: string; label: string; min: number; max: number }[] = [
  { key: 'overdue', label: 'معوق', min: -1_000_000, max: -1 },
  { key: 'h0_7', label: '۰ تا ۷ روز', min: 0, max: 7 },
  { key: 'h8_14', label: '۸ تا ۱۴ روز', min: 8, max: 14 },
  { key: 'h15_30', label: '۱۵ تا ۳۰ روز', min: 15, max: 30 },
  { key: 'h31_60', label: '۳۱ تا ۶۰ روز', min: 31, max: 60 },
  { key: 'h61_90', label: '۶۱ تا ۹۰ روز', min: 61, max: 90 },
  { key: 'h90p', label: '۹۰+ روز', min: 91, max: 100_000_000 },
]

const fa = (v: number) => v.toLocaleString('fa-IR')
const faC = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

export const CHEQUE_RISK_LEVEL_FA: Record<ChequeRiskLevel, string> = {
  healthy: 'پوشش مطلوب',
  watch: 'نیازمند مراقبت',
  critical: 'بحرانی',
}

/**
 * ساخت تحلیل ریسک چک‌ها از چک‌های در دست.
 * بدون چک در دست → null. نسبت پوشش با سقف ۹۹۹٪ گزارش می‌شود.
 */
export function buildChequeRisk(cheques: ChequeRiskCheque[], walletBalance: number, now: Date): ChequeRiskResult | null {
  const valid = cheques.filter((c) => Number.isFinite(c.amount) && c.amount > 0 && Number.isFinite(c.dueMs))
  if (valid.length === 0) return null

  const buckets = HORIZONS.map((h) => ({ ...h, received: 0, issued: 0, count: 0, overdueIssued: 0 }))
  const bucketOf = (dueMs: number): (typeof buckets)[number] => {
    const days = Math.ceil((dueMs - now.getTime()) / DAY_MS)
    const found = buckets.find((b) => days >= b.min && days <= b.max)
    return found ?? buckets[buckets.length - 1]
  }

  for (const c of valid) {
    const b = bucketOf(c.dueMs)
    b.count += 1
    if (c.direction === 'RECEIVED') b.received += c.amount
    else {
      b.issued += c.amount
      if (b.key === 'overdue') b.overdueIssued += 1
    }
  }

  const totalReceived = buckets.reduce((a, b) => a + b.received, 0)
  const totalIssued = buckets.reduce((a, b) => a + b.issued, 0)
  const wallet = Math.max(0, Number.isFinite(walletBalance) ? walletBalance : 0)
  const coverRatioPct =
    totalIssued > 0 ? Math.min(999, Math.round(((totalReceived + wallet) / totalIssued) * 100)) : null

  const level: ChequeRiskLevel =
    totalIssued === 0 || (coverRatioPct !== null && coverRatioPct >= 120)
      ? 'healthy'
      : coverRatioPct !== null && coverRatioPct >= 80
        ? 'watch'
        : 'critical'

  // بزرگ‌ترین مواجهه پرداختنی بر طرف حساب
  const partyMap = new Map<string, { amount: number; count: number }>()
  for (const c of valid) {
    if (c.direction !== 'ISSUED') continue
    const key = (c.partyName ?? '').trim() || 'نامشخص'
    const cur = partyMap.get(key) ?? { amount: 0, count: 0 }
    cur.amount += c.amount
    cur.count += 1
    partyMap.set(key, cur)
  }
  let topParty: ChequeRiskResult['topParty'] = null
  for (const [name, v] of partyMap) {
    if (topParty === null || v.amount > topParty.amount) topParty = { name, amount: v.amount, count: v.count }
  }

  const overdue = buckets[0]
  const narrative: string[] = []
  narrative.push(
    `مواجهه چک پرداختنی ${faC(totalIssued)} تومان در برابر پوشش ${faC(totalReceived + wallet)} تومان (چک دریافتی + کیف پول) است.`,
  )
  if (totalIssued > 0) {
    narrative.push(`نسبت پوشش ${fa(coverRatioPct ?? 0)}٪ — ${CHEQUE_RISK_LEVEL_FA[level]}.`)
  } else {
    narrative.push('هیچ چک پرداختنی در دست ندارید — مواجهه نقدی صفر است.')
  }
  if (overdue.issued > 0) {
    narrative.push(`${fa(overdueIssuedCount(buckets))} چک پرداختنی از سررسید گذشته (${faC(overdue.issued)} تومان) — تسویه یا تعویض فوری لازم است.`)
  }
  if (topParty) {
    narrative.push(`بزرگ‌ترین مواجهه طرف حساب: «${topParty.name}» با ${faC(topParty.amount)} تومان در ${fa(topParty.count)} چک.`)
  }

  return {
    horizons: buckets.map((b) => ({
      key: b.key,
      label: b.label,
      received: b.received,
      issued: b.issued,
      count: b.count,
      overdueIssued: b.overdueIssued,
    })),
    totalReceived,
    totalIssued,
    coverRatioPct,
    walletBalance: wallet,
    topParty,
    level,
    narrative,
  }
}

function overdueIssuedCount(buckets: { overdueIssued: number }[]): number {
  return buckets.reduce((a, b) => a + b.overdueIssued, 0)
}

/** مجموع مواجهه پرداختنی افق معوق — برای متن اعلان هشدار */
export function chequeRiskOverdueIssued(result: ChequeRiskResult): number {
  return result.horizons.find((h) => h.key === 'overdue')?.issued ?? 0
}
