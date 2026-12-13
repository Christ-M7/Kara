/*
  موتور ترکیب اقلام فروش کارا (نسخهٔ ۱۸.۰ — نسل یازدهم چارت هوشمند)
  اقلام فاکتورهای جریان درآمد (ISSUED/SENT/PAID) در پنجرهٔ ۱۲ ماهه:
    ۱) گروه‌بندی بر شرح نرمال‌شدهٔ قلم (فشرده‌سازی فاصله‌ها)
    ۲) پنج قلم برتر بر درآمد پنجره + دستهٔ «سایر اقلام»
    ۳) سری ماهانهٔ هر قلم (۱۲ نقطه) — هم‌الگو با روند دسته‌های هزینهٔ نسل دهم
    ۴) ریسک وابستگی: سهم قلم نخست (top1SharePct) در سه سطح diverse/watch/critical
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type ItemSaleInput = {
  description: string
  /** مبلغ نهایی قلم پس از تخفیف (تومان) */
  total: number
  /** وضعیت فاکتور مادر — فقط جریان درآمد پذیرفته می‌شود */
  status: string
  /** مبنای ماه: صدور یا ساخت فاکتور (میلی‌ثانیه) */
  invoiceAtMs: number
}

export type ItemMixRow = {
  key: string
  label: string
  revenue: number
  count: number
  sharePct: number
}

export type ItemMixSeries = {
  key: string
  label: string
  total: number
  points: { key: string; label: string; amount: number }[]
}

export type ItemMixLevel = 'diverse' | 'watch' | 'critical'

export type ItemMixResult = {
  items: ItemMixRow[]
  totalRevenue: number
  top1SharePct: number
  top3SharePct: number
  level: ItemMixLevel
  series: ItemMixSeries[]
  narrative: string[]
}

const FLOW_STATUSES = new Set(['ISSUED', 'SENT', 'PAID'])
const TOP_N = 5
const OTHERS_KEY = '__OTHERS__'
const OTHERS_LABEL = 'سایر اقلام'

// آستانه‌های وابستگی سهم قلم نخست
const CRITICAL_TOP1 = 60
const WATCH_TOP1 = 40

const fa = (v: number) => v.toLocaleString('fa-IR')
const faC = (v: number) => new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

function normalizeItem(text: string): string {
  return String(text ?? '')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** اقلام کمتر از دو قلم متمایز یا درآمد صفر → null (تحلیل بی‌معنا) */
export function buildItemMix(
  items: ItemSaleInput[],
  months: { key: string; label: string }[],
): ItemMixResult | null {
  if (!Array.isArray(months) || months.length === 0) return null
  const monthKeys = new Set(months.map((m) => m.key))
  const monthLabel = new Map(months.map((m) => [m.key, m.label]))

  const valid = items.filter(
    (i) => i && FLOW_STATUSES.has(i.status) && Number.isFinite(i.total) && i.total > 0 && Number.isFinite(i.invoiceAtMs),
  )
  const groups = new Map<string, { label: string; revenue: number; count: number; byMonth: Map<string, number> }>()
  let totalRevenue = 0

  for (const it of valid) {
    const monthKey = new Date(it.invoiceAtMs).toISOString().slice(0, 7)
    if (!monthKeys.has(monthKey)) continue // خارج پنجرهٔ ۱۲ ماهه
    const norm = normalizeItem(it.description)
    if (!norm) continue
    const g = groups.get(norm) ?? { label: norm, revenue: 0, count: 0, byMonth: new Map() }
    g.revenue += it.total
    g.count += 1
    g.byMonth.set(monthKey, (g.byMonth.get(monthKey) ?? 0) + it.total)
    groups.set(norm, g)
    totalRevenue += it.total
  }

  if (groups.size < 2 || totalRevenue <= 0) return null

  const sorted = [...groups.values()].sort((a, b) => b.revenue - a.revenue)
  const top = sorted.slice(0, TOP_N)
  const rest = sorted.slice(TOP_N)
  const restRevenue = rest.reduce((a, g) => a + g.revenue, 0)
  const restCount = rest.reduce((a, g) => a + g.count, 0)

  const rows: ItemMixRow[] = top.map((g) => ({
    key: g.label,
    label: g.label.length > 24 ? g.label.slice(0, 24) + '…' : g.label,
    revenue: g.revenue,
    count: g.count,
    sharePct: Math.round((g.revenue / totalRevenue) * 100),
  }))
  if (restRevenue > 0) {
    rows.push({ key: OTHERS_KEY, label: OTHERS_LABEL, revenue: restRevenue, count: restCount, sharePct: Math.round((restRevenue / totalRevenue) * 100) })
  }

  const top1SharePct = rows[0]?.sharePct ?? 0
  const top3SharePct = Math.round(rows.slice(0, 3).reduce((a, r) => a + r.sharePct, 0))
  const level: ItemMixLevel = top1SharePct >= CRITICAL_TOP1 ? 'critical' : top1SharePct >= WATCH_TOP1 ? 'watch' : 'diverse'

  // سری ماهانهٔ هر قلم برتر + سایر — هم‌الگو با روند دسته‌های هزینه
  const series: ItemMixSeries[] = []
  for (const row of rows) {
    const byMonth = row.key === OTHERS_KEY ? rest.reduce((acc, g) => {
      for (const [k, v] of g.byMonth) acc.set(k, (acc.get(k) ?? 0) + v)
      return acc
    }, new Map<string, number>()) : groups.get(row.key)?.byMonth ?? new Map<string, number>()
    series.push({
      key: row.key,
      label: row.label,
      total: row.revenue,
      points: months.map((m) => ({ key: m.key, label: m.label, amount: byMonth.get(m.key) ?? 0 })),
    })
  }

  const narrative: string[] = []
  narrative.push(
    `${fa(groups.size)} قلم متمایز در ${fa(valid.length)} خط فاکتور پنجره ثبت شده؛ جمع درآمد پنجره ${faC(totalRevenue)} تومان است.`,
  )
  narrative.push(
    level === 'critical'
      ? `وابستگی بحرانی: ${fa(top1SharePct)}٪ درآمد فقط از «${rows[0].label}» می‌آید — تنوع محصول/خدمت برای کاهش ریسک لازم است.`
      : level === 'watch'
        ? `سهم قلم نخست «${rows[0].label}» ${fa(top1SharePct)}٪ است — در ناحیهٔ مراقبت؛ پرورش اقلام دوم و سوم توصیه می‌شود.`
        : `سبد اقلام متنوع است؛ سهم قلم نخست «${rows[0].label}» تنها ${fa(top1SharePct)}٪ و سه قلم نخست ${fa(top3SharePct)}٪ درآمد را می‌سازند.`,
  )
  narrative.push(
    `سه قلم نخست ${fa(top3SharePct)}٪ درآمد پنجره را می‌سازند؛ ${fa(rest.length)} قلم باقی در گروه «سایر اقلام» تجمیع شده‌اند.`,
  )

  return { items: rows, totalRevenue, top1SharePct, top3SharePct, level, series, narrative }
}
