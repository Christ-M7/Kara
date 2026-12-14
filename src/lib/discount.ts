/*
  موتور اثر تخفیف کارا (نسخهٔ ۲۰.۰ — نسل سیزدهم چارت هوشمند)
  پاسخ به پرسش قطعی: «چقدر از درآمد بالقوه در قالب تخفیف واگذار می‌شود؟»
  درآمد لیست = تعداد × واحد × ۱۰۰ ÷ (۱۰۰ − درصد تخفیف خطی) معادل همان خط است —
  در این موتور مقدار لیست و خالص از فاکتور می‌آید و نشت = لیست − خالص.
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type DiscountPoint = {
  key: string
  label: string
  /** جمع درآمد لیست ماه (پیش از تخفیف) */
  listTotal: number
  /** جمع درآمد خالص ماه (پس از تخفیف — همان total فاکتور) */
  netTotal: number
  /** درصد نشت تخفیف ماه — لیست صفر → null */
  leakPct: number | null
}

export type DiscountTopRow = {
  description: string
  /** جمع تخفیف واگذارشدهٔ قلم (تومان) */
  discountTotal: number
  /** درصد تخفیف وزن‌دار قلم — تخفیف ÷ لیست قلم */
  discountPct: number
  /** سهم این قلم از کل تخفیف پنجره (درصد) */
  leakSharePct: number
}

export type DiscountLevel = 'healthy' | 'watch' | 'critical'

export type DiscountResult = {
  points: DiscountPoint[]
  listTotal12: number
  netTotal12: number
  discountTotal12: number
  /** درصد نشت کل پنجره — لیست صفر → null */
  leakPct: number | null
  /** تعداد اقلام دارای تخفیف */
  discountedCount: number
  /** سهم اقلام دارای تخفیف از کل اقلام (درصد) */
  discountedSharePct: number
  /** سه قلم با بیشترین تخفیف واگذارشده */
  topDiscounted: DiscountTopRow[]
  items: number
  level: DiscountLevel
  narrative: string[]
}

/** نرمال‌سازی توضیح قلم — فاصله/نیم‌فاصله/ی‌ک عربی (هم‌سو با موتور ترکیب اقلام) */
function normDesc(s: string): string {
  return s
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * اثر و نشت تخفیف — حداقل یک قلم جریان درآمد لازم است؛ وگرنه null.
 * نشت هر قلم = لیست − خالص (هر مقدار منفی از گردش فاکتور → صفر).
 * ماه بی‌لیست هرگز نشت نمی‌سازد (leakPct → null نه صفر).
 */
export function buildDiscountImpact(
  items: { monthIdx: number; listTotal: number; netTotal: number; discountPct: number; description: string }[],
  months: { key: string; label: string }[],
): DiscountResult | null {
  const clean = items.filter((it) => Number.isFinite(it.monthIdx) && it.monthIdx >= 0 && it.monthIdx < months.length)
  if (clean.length === 0) return null

  const monthList = new Array(months.length).fill(0) as number[]
  const monthNet = new Array(months.length).fill(0) as number[]
  const byDesc = new Map<string, { description: string; discountTotal: number; listTotal: number; count: number }>()

  let listTotal12 = 0
  let netTotal12 = 0
  let discountedCount = 0

  for (const it of clean) {
    const list = Number.isFinite(it.listTotal) && it.listTotal > 0 ? it.listTotal : 0
    const net = Number.isFinite(it.netTotal) && it.netTotal > 0 ? it.netTotal : 0
    const leak = Math.max(0, list - net)
    const i = Math.floor(it.monthIdx)
    monthList[i] += list
    monthNet[i] += net
    listTotal12 += list
    netTotal12 += net
    if (Number.isFinite(it.discountPct) && it.discountPct > 0) discountedCount += 1
    if (leak > 0) {
      const desc = typeof it.description === 'string' && it.description.trim() !== '' ? it.description.trim() : 'قلم بدون توضیح'
      const key = normDesc(desc)
      const row = byDesc.get(key) ?? { description: desc, discountTotal: 0, listTotal: 0, count: 0 }
      row.discountTotal += leak
      row.listTotal += list
      row.count += 1
      byDesc.set(key, row)
    }
  }

  const discountTotal12 = Math.max(0, listTotal12 - netTotal12)
  const points: DiscountPoint[] = months.map((m, i) => ({
    key: m.key,
    label: m.label,
    listTotal: Math.round(monthList[i]),
    netTotal: Math.round(monthNet[i]),
    leakPct: monthList[i] > 0 ? Math.round(((monthList[i] - monthNet[i]) / monthList[i]) * 100) : null,
  }))

  const leakPct = listTotal12 > 0 ? Math.round((discountTotal12 / listTotal12) * 100) : null
  const discountedSharePct = Math.round((discountedCount / clean.length) * 100)
  const topDiscounted: DiscountTopRow[] = [...byDesc.values()]
    .sort((a, b) => b.discountTotal - a.discountTotal)
    .slice(0, 3)
    .map((r) => ({
      description: r.description,
      discountTotal: Math.round(r.discountTotal),
      discountPct: r.listTotal > 0 ? Math.round((r.discountTotal / r.listTotal) * 100) : 0,
      leakSharePct: discountTotal12 > 0 ? Math.round((r.discountTotal / discountTotal12) * 100) : 0,
    }))

  const level: DiscountLevel = leakPct === null || leakPct < 5 ? 'healthy' : leakPct < 15 ? 'watch' : 'critical'

  const fa = (v: number) => Math.round(v).toLocaleString('fa-IR')
  const faC = (v: number) => new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)
  const narrative: string[] = []
  if (leakPct === null || leakPct === 0) {
    narrative.push('تخفیفی در جریان درآمد پنجره واگذار نشده — درآمد لیست و خالص یکسان‌اند.')
    if (discountedCount === 0) narrative.push('هیچ قلمی درصد تخفیف ندارد — اهرم فروش تخفیف‌محور بلااستفاده است؛ می‌توانید برای تسریع وصول هدفمند استفاده کنید.')
  } else {
    narrative.push(
      level === 'healthy'
        ? `${fa(leakPct)}٪ از درآمد لیست در قالب تخفیف واگذار شده (${faC(discountTotal12)} تومان) — در باند سالم است.`
        : level === 'watch'
          ? `${fa(leakPct)}٪ از درآمد لیست به تخفیف می‌رود (${faC(discountTotal12)} تومان) — سهم قابل توجهی از اهرم قیمت صرف تخفیف شده؛ سیاست تخفیف را مستند کنید.`
          : `${fa(leakPct)}٪ از درآمد لیست به تخفیف می‌رود (${faC(discountTotal12)} تومان) — نشت سنگین قیمت؛ سقف تخفیف نقش‌ها و حداقل حاشیه تعیین کنید.`,
    )
    narrative.push(`${fa(discountedSharePct)}٪ اقلام دارای درصد تخفیف‌اند و بیشترین نشت در «${topDiscounted[0]?.description ?? '—'}» با ${fa(topDiscounted[0]?.leakSharePct ?? 0)}٪ از کل تخفیف است.`)
  }

  return {
    points,
    listTotal12: Math.round(listTotal12),
    netTotal12: Math.round(netTotal12),
    discountTotal12,
    leakPct,
    discountedCount,
    discountedSharePct,
    topDiscounted,
    items: clean.length,
    level,
    narrative,
  }
}
