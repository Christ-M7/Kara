/*
  موتور سگمنت‌بندی RFM مشتریان کارا (نسخهٔ ۱۸.۰ — نسل یازدهم چارت هوشمند)
  سه بُعد قطعی برای هر مشتری پرداخت‌کنندهٔ پنجره:
    Recency — روز از آخرین پرداخت (آستانه‌های ۱۴/۳۰/۶۰/۹۰ روز)
    Frequency — تعداد فاکتور پرداخت‌شده (آستانه‌های ۲/۴/۸)
    Monetary — نسبت جمع پرداخت به میانگین سازمان (آستانه‌های ۰.۷۵/۱.۵/۳ برابر)
  سگمنت‌های شش‌گانهٔ فارسی با قواعد قطعی (بدون percentile — تکرارپذیر):
    قهرمان / وفادار / سردشونده / تازه‌وارد / در خطر / خفته
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — now ورودی است.
*/

export type RfmSegment = 'champion' | 'loyal' | 'cooling' | 'newcomer' | 'at_risk' | 'dormant'

export const RFM_SEGMENT_LABELS: Record<RfmSegment, string> = {
  champion: 'قهرمان',
  loyal: 'وفادار',
  cooling: 'سردشونده',
  newcomer: 'تازه‌وارد',
  at_risk: 'در خطر',
  dormant: 'خفته',
}

export const RFM_SEGMENT_HINTS: Record<RfmSegment, string> = {
  champion: 'پروندهٔ ویژه و حفظ رابطه',
  loyal: 'فروش مکمل و پلن تکراری',
  cooling: 'تماس پیگیری پیش از سرد شدن',
  newcomer: 'تجربهٔ خرید دوم — مسیر وفاداری',
  at_risk: 'کمپین بازگشت و تسهیل پرداخت',
  dormant: 'بازفعال‌سازی پیامکی با پیشنهاد محدود',
}

export type RfmCustomerInput = {
  id: string
  name: string
  /** آخرین پرداخت (میلی‌ثانیه) — null یعنی در پنجره پرداختی ثبت نشده */
  lastPaidMs: number | null
  /** تعداد فاکتور پرداخت‌شدهٔ پنجره */
  paidCount: number
  /** جمع پرداخت پنجره (تومان) */
  paidTotal: number
}

export type RfmRow = {
  id: string
  name: string
  recencyDays: number | null
  r: number
  f: number
  m: number
  /** نمرهٔ ترکیبی ۰..۱۰۰ — وزن R:۲ / F:۲ / M:۱ */
  scorePct: number
  segment: RfmSegment
  paidTotal: number
}

export type RfmSegmentRow = {
  segment: RfmSegment
  label: string
  hint: string
  count: number
  paidTotal: number
  /** سهم درآمد سگمنت از کل پرداخت پنجره (درصد) */
  sharePct: number
}

export type RfmResult = {
  customers: RfmRow[]
  segments: RfmSegmentRow[]
  /** جمع درآمد سگمنت «در خطر» — مشتریان ارزشمند در آستانهٔ ریزش */
  atRiskRevenue: number
  /** جمع درآمد سگمنت «خفته» — ظرفیت بازفعال‌سازی */
  dormantRevenue: number
  topSegment: { segment: RfmSegment; label: string; paidTotal: number } | null
  narrative: string[]
}

const DAY_MS = 24 * 60 * 60 * 1000

// نمرهٔ ۱..۵ هر بُعد با مرزهای قطعی
function recencyScore(lastPaidMs: number | null, nowMs: number): { days: number | null; r: number } {
  if (lastPaidMs === null || !Number.isFinite(lastPaidMs)) return { days: null, r: 1 }
  const days = Math.max(0, Math.floor((nowMs - lastPaidMs) / DAY_MS))
  const r = days <= 14 ? 5 : days <= 30 ? 4 : days <= 60 ? 3 : days <= 90 ? 2 : 1
  return { days, r }
}

function frequencyScore(paidCount: number): number {
  if (!Number.isFinite(paidCount) || paidCount <= 0) return 1
  return paidCount >= 8 ? 5 : paidCount >= 4 ? 4 : paidCount >= 2 ? 3 : 2
}

function monetaryScore(paidTotal: number, avgTotal: number): number {
  if (!Number.isFinite(paidTotal) || paidTotal <= 0 || avgTotal <= 0) return 1
  const ratio = paidTotal / avgTotal
  return ratio >= 3 ? 5 : ratio >= 1.5 ? 4 : ratio >= 0.75 ? 3 : 2
}

// سگمنت با قواعد قطعی — ترتیب اهمیت
export function rfmSegmentOf(r: number, f: number): RfmSegment {
  if (f >= 4 && r >= 4) return 'champion'
  if (f >= 3 && r >= 3) return 'loyal'
  if (f <= 2 && r >= 4) return 'newcomer'
  if (f >= 3 && r <= 2) return 'at_risk'
  if (f <= 2 && r === 3) return 'cooling'
  return 'dormant'
}

/** کمتر از دو مشتری پرداخت‌کننده → null (تحلیل بی‌معنا) */
export function buildRfmSegments(customers: RfmCustomerInput[], nowMs: number): RfmResult | null {
  const rows = customers.filter((c) => c && c.id && c.name)
  if (rows.length < 2) return null

  const paidSum = rows.reduce((a, c) => a + Math.max(0, c.paidTotal), 0)
  const avgTotal = paidSum / rows.length

  const tagged: RfmRow[] = rows.map((c) => {
    const { days, r } = recencyScore(c.lastPaidMs, nowMs)
    const f = frequencyScore(c.paidCount)
    const m = monetaryScore(c.paidTotal, avgTotal)
    return {
      id: c.id,
      name: c.name,
      recencyDays: days,
      r,
      f,
      m,
      scorePct: Math.round(((r * 2 + f * 2 + m) / 25) * 100),
      segment: rfmSegmentOf(r, f),
      paidTotal: Math.max(0, c.paidTotal),
    }
  })

  const segments: RfmSegmentRow[] = (Object.keys(RFM_SEGMENT_LABELS) as RfmSegment[]).map((seg) => {
    const members = tagged.filter((t) => t.segment === seg)
    const total = members.reduce((a, t) => a + t.paidTotal, 0)
    return {
      segment: seg,
      label: RFM_SEGMENT_LABELS[seg],
      hint: RFM_SEGMENT_HINTS[seg],
      count: members.length,
      paidTotal: total,
      sharePct: paidSum > 0 ? Math.round((total / paidSum) * 100) : 0,
    }
  }).filter((s) => s.count > 0)

  const atRiskRevenue = tagged.filter((t) => t.segment === 'at_risk').reduce((a, t) => a + t.paidTotal, 0)
  const dormantRevenue = tagged.filter((t) => t.segment === 'dormant').reduce((a, t) => a + t.paidTotal, 0)
  const topRow = segments.reduce<RfmSegmentRow | null>((acc, s) => (acc === null || s.paidTotal > acc.paidTotal ? s : acc), null)

  const fa = (v: number) => v.toLocaleString('fa-IR')
  const faC = (v: number) => new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

  const narrative: string[] = []
  const atRisk = segments.find((s) => s.segment === 'at_risk')
  const dormant = segments.find((s) => s.segment === 'dormant')
  narrative.push(
    `${fa(tagged.length)} مشتری پرداخت‌کنندهٔ پنجره به ${fa(segments.length)} سگمنت فعال تقسیم شدند.`,
  )
  narrative.push(
    topRow && topRow.paidTotal > 0
      ? `سگمنت «${topRow.label}» با ${faC(topRow.paidTotal)} تومان و سهم ${fa(topRow.sharePct)}٪ درآمد، بزرگ‌ترین گروه است — ${RFM_SEGMENT_HINTS[topRow.segment]}.`
      : 'هنوز پرداخت معناداری در پنجره ثبت نشده است.',
  )
  narrative.push(
    atRisk || dormant
      ? `مجموع درآمد در آستانهٔ ریزش: ${faC(atRiskRevenue + dormantRevenue)} تومان (${fa(atRisk?.count ?? 0)} در خطر + ${fa(dormant?.count ?? 0)} خفته) — کمپین بازگشت ارزان‌ترین رشد است.`
      : 'هیچ مشتری در خطر یا خفته‌ای وجود ندارد — سبد مشتریان سالم است.',
  )

  return { customers: tagged, segments, atRiskRevenue, dormantRevenue, topSegment: topRow ? { segment: topRow.segment, label: topRow.label, paidTotal: topRow.paidTotal } : null, narrative }
}
