/*
  موتور مواجههٔ طرف‌حساب‌ها کارا (نسخهٔ ۱۹.۰ — نسل دوازدهم چارت هوشمند)
  تجمیع چک‌های در دست هر طرف‌حساب (نام نرمال‌شده): دریافتی/پرداختنی/مواجهه خالص
  + نسبت پوشش هر طرف + سهم بزرگ‌ترین طرف از کل حرکت — کشف وابستگی به یک طرف‌حساب.
  مکمل ماتریس ریسک چک‌های نسل نهم (که افق‌محور است) با نمای طرف‌محور.
  قرارداد موتورهای محض: هیچ Date.now/Math.random/fetch — now ورودی است.
*/

export type CounterpartyRow = {
  /** نام نرمال‌شدهٔ طرف‌حساب */
  party: string
  received: number
  issued: number
  /** دریافتی − پرداختنی (تومان — مثبت یعنی ورودی خالص چک در دست) */
  net: number
  /** دریافتی ÷ پرداختنی (درصد) — بدون چک پرداختنی → null */
  coverPct: number | null
  /** جمع چک دریافتی این طرف با سررسید تا ۳۰ روز آینده (تومان) */
  due30: number
}

export type CounterpartyLevel = 'diverse' | 'watch' | 'critical'

export type CounterpartyResult = {
  /** شش طرف برتر بر جمع حرکت (دریافتی + پرداختنی) */
  rows: CounterpartyRow[]
  parties: number
  totalMovement: number
  /** سهم بزرگ‌ترین طرف از کل حرکت (درصد) */
  top1SharePct: number
  level: CounterpartyLevel
  narrative: string[]
}

// نرمال‌سازی نام طرف‌حساب — هم‌سو با نرمال‌سازی نام مشتری موتور هوشمند
function normParty(s: string): string {
  return s
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * مواجههٔ طرف‌حساب‌ها — حداقل دو طرف با حرکت معنادار لازم است؛ وگرنه null.
 * سطح بر سهم بزرگ‌ترین طرف: diverse < ۳۵٪ / watch < ۵۵٪ / critical ≥ ۵۵٪.
 */
export function buildCounterpartyExposure(
  cheques: { partyName: string; amount: number; direction: 'RECEIVED' | 'ISSUED'; dueMs: number }[],
  nowMs: number,
): CounterpartyResult | null {
  const clean = cheques.filter(
    (c) => c && normParty(c.partyName ?? '') !== '' && Number.isFinite(c.amount) && c.amount > 0,
  )
  const groups = new Map<string, { received: number; issued: number; due30: number }>()
  for (const c of clean) {
    const key = normParty(c.partyName)
    const g = groups.get(key) ?? { received: 0, issued: 0, due30: 0 }
    if (c.direction === 'RECEIVED') {
      g.received += c.amount
      if (c.dueMs <= nowMs + 30 * 24 * 60 * 60 * 1000) g.due30 += c.amount
    } else {
      g.issued += c.amount
    }
    groups.set(key, g)
  }
  const movers = [...groups.entries()].filter(([, g]) => g.received + g.issued > 0)
  if (movers.length < 2) return null

  const rows: CounterpartyRow[] = movers
    .map(([party, g]) => ({
      party,
      received: Math.round(g.received),
      issued: Math.round(g.issued),
      net: Math.round(g.received - g.issued),
      coverPct: g.issued > 0 ? Math.round((g.received / g.issued) * 100) : null,
      due30: Math.round(g.due30),
    }))
    .sort((a, b) => b.received + b.issued - (a.received + a.issued))
    .slice(0, 6)

  const totalMovement = [...groups.values()].reduce((a, g) => a + g.received + g.issued, 0)
  const top1SharePct = totalMovement > 0 ? Math.round((Math.max(...rows.map((r) => r.received + r.issued)) / totalMovement) * 100) : 0
  const level: CounterpartyLevel = top1SharePct >= 55 ? 'critical' : top1SharePct >= 35 ? 'watch' : 'diverse'

  const fa = (v: number) => Math.round(v).toLocaleString('fa-IR')
  const faC = (v: number) => new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)
  const narrative: string[] = []
  narrative.push(
    `${fa(movers.length)} طرف‌حساب چک در دست فعال‌اند و بزرگ‌ترین طرف ${fa(top1SharePct)}٪ کل حرکت چک را می‌سازد.`,
  )
  const top = rows[0]
  narrative.push(
    top.coverPct !== null
      ? `طرف نخست «${top.party}»: ${faC(top.received)} دریافتی در برابر ${faC(top.issued)} پرداختنی با پوشش ${fa(top.coverPct)}٪.`
      : `طرف نخست «${top.party}»: ${faC(top.received)} تومان چک دریافتی در دست — بدون چک پرداختنی رو به آن.`,
  )
  narrative.push(
    level === 'diverse'
      ? 'توزیع مواجهه متنوع است — ریسک تک‌طرف پایین است.'
      : level === 'watch'
        ? 'وابستگی به یک طرف‌حساب در ناحیهٔ مراقبت است — تنوع‌بخشی به طرف‌های معامله توصیه می‌شود.'
        : 'وابستگی بحرانی به یک طرف‌حساب — خرابی پرداخت این طرف، نقدینگی را مستقیم می‌کوبد؛ سناریوی جایگزین آماده کنید.',
  )

  return { rows, parties: movers.length, totalMovement: Math.round(totalMovement), top1SharePct, level, narrative }
}
