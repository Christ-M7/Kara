/*
  موتور تمرکز درآمد کارا (نسخه ۱۶.۰ — نسل نهم چارت هوشمند) — کاملاً قطعی و بدون شبکه
  ورودی: پرداخت هر مشتری در پنجره ۱۲ ماهه (از موتور داده نمودارها).
  خروجی: منحنی لورنز (سهم تجمعی درآمد در برابر سهم تجمعی مشتریان) + ضریب جینی +
  سهم بزرگ‌ترین مشتری + شمارش پارتو (چند مشتری ۸۰٪ درآمد را می‌سازند).
  سطح تمرکز: high (جینی ≥ ۰.۶ یا سهم برترین ≥ ۴۰٪) / medium (جینی ≥ ۰.۴۵ یا ≥ ۲۵٪) / low.
  قرارداد همان موتورهای دیگر: هیچ Date.now/Math.random/fetch — قابل تست در هارنس.
*/

export type ConcentrationCustomer = { name: string; total: number }

export type LorenzPoint = {
  /** درصد تجمعی مشتریان (۰ تا ۱۰۰) — از کم‌پرداخت‌ترین به پرپرداخت‌ترین */
  x: number
  /** درصد تجمعی درآمد (۰ تا ۱۰۰) */
  actual: number
}

export type ConcentrationLevel = 'low' | 'medium' | 'high'

export type ConcentrationResult = {
  /** تعداد مشتریان پرداخت‌کننده */
  customers: number
  /** جمع پرداخت ۱۲ ماه (تومان) */
  total: number
  /** نقاط منحنی لورنز — از (۰،۰) تا (۱۰۰،۱۰۰) */
  lorenz: LorenzPoint[]
  /** ضریب جینی ۰..۱ — صفر یعنی برابری کامل */
  gini: number
  /** سهم بزرگ‌ترین مشتری از کل درآمد (درصد) */
  top1SharePct: number
  /** سهم سه مشتری برتر از کل درآمد (درصد) */
  top3SharePct: number
  /** چند مشتری ۸۰٪ درآمد را می‌سازند */
  paretoCount: number
  /** سهم مشتریان پارتو از سبد (درصد) */
  paretoPct: number
  level: ConcentrationLevel
  narrative: string[]
}

const fa = (v: number) => v.toLocaleString('fa-IR')
const faC = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

export const CONCENTRATION_LEVEL_FA: Record<ConcentrationLevel, string> = {
  low: 'سبد متوازن',
  medium: 'تمرکز متوسط',
  high: 'تمرکز بالا',
}

/**
 * ساخت تحلیل تمرکز درآمد از پرداخت هر مشتری.
 * کمتر از دو مشتری پرداخت‌کننده یا جمع صفر → null (تحلیل بی‌معنا).
 */
export function buildConcentration(customers: ConcentrationCustomer[]): ConcentrationResult | null {
  const rows = customers.filter((c) => Number.isFinite(c.total) && c.total > 0)
  if (rows.length < 2) return null
  const total = rows.reduce((a, c) => a + c.total, 0)
  if (!(total > 0)) return null
  const n = rows.length

  // منحنی لورنز — مرتب‌سازی صعودی بر مبلغ؛ نقاط (۰،۰) و (۱۰۰،۱۰۰) همیشه در انتها و ابتدا
  const asc = [...rows].sort((a, b) => a.total - b.total)
  const lorenz: LorenzPoint[] = [{ x: 0, actual: 0 }]
  let cum = 0
  for (let i = 0; i < n; i++) {
    cum += asc[i].total
    lorenz.push({
      x: Math.round(((i + 1) / n) * 100),
      actual: Math.round((cum / total) * 100),
    })
  }
  // تضمین نقطه پایانی دقیق (۱۰۰، ۱۰۰) باوجود گرد کردن
  lorenz[lorenz.length - 1] = { x: 100, actual: 100 }

  // ضریب جینی گسسته — مرتب‌سازی صعودی: G = (2·Σ i·vᵢ)/(n·Σv) − (n+1)/n
  let rankSum = 0
  for (let i = 0; i < n; i++) rankSum += (i + 1) * asc[i].total
  const gini = Math.round((2 * rankSum / (n * total) - (n + 1) / n) * 100) / 100

  // سهم برترین‌ها — مرتب‌سازی نزولی
  const desc = [...rows].sort((a, b) => b.total - a.total)
  const top1SharePct = Math.round((desc[0].total / total) * 100)
  const top3 = desc.slice(0, 3).reduce((a, c) => a + c.total, 0)
  const top3SharePct = Math.round((top3 / total) * 100)

  // کشف پارتو — کمترین تعداد مشتری که ۸۰٪ درآمد را می‌سازند
  let acc = 0
  let paretoCount = 0
  for (const c of desc) {
    acc += c.total
    paretoCount += 1
    if ((acc / total) * 100 >= 80) break
  }
  const paretoPct = Math.round((paretoCount / n) * 100)

  const level: ConcentrationLevel =
    gini >= 0.6 || top1SharePct >= 40 ? 'high' : gini >= 0.45 || top1SharePct >= 25 ? 'medium' : 'low'

  const narrative: string[] = []
  narrative.push(`ضریب جینی درآمد ${fa(gini)} است — ${CONCENTRATION_LEVEL_FA[level]}.`)
  narrative.push(
    `بزرگ‌ترین مشتری ${fa(top1SharePct)}٪ درآمد را می‌سازد و ${fa(paretoCount)} مشتری (${fa(paretoPct)}٪ سبد) ۸۰٪ درآمد را پوشش می‌دهند.`,
  )
  if (level === 'high') {
    narrative.push('ریسک تمرکز جدی است — از دست دادن یک مشتری بزرگ، درآمد را به‌یک‌باره می‌بُرد؛ تنوع‌بخشی سبد را در اولویت فروش بگذارید.')
  } else if (level === 'medium') {
    narrative.push('تمرکز متوسط است — توسعه مشتریان میانی به لایه‌های بالاتر، پایداری درآمد را تقویت می‌کند.')
  } else {
    narrative.push('سبد مشتریان متوازن است — ریسک نوسان درآمد از سمت یک مشتری محدود است.')
  }

  return { customers: n, total, lorenz, gini, top1SharePct, top3SharePct, paretoCount, paretoPct, level, narrative }
}

/** روایت کوتاه مقدار مواجهه برای تولتیپ/کارت — فرمت مشترک تومان فشرده */
export function concentrationCompact(v: number): string {
  return faC(v)
}
