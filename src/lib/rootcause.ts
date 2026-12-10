/*
  ریشه‌یابی ناهنجاری کارا (نسخه ۱۳.۰) — موتور محض توصیف تغییر ماه‌به‌ماه
  ورودی: نقشه پرداخت هر مشتری در ماه جاری و ماه قبل (پنجره ۱۲ ماهه موتور داده)
  خروجی: تجزیه تغییر به «مشتریان جدید / بازگشته» + بزرگ‌ترین محرک‌ها با روایت فارسی
  قرارداد «مشتری جدید»: اولین پرداخت ثبت‌شده‌اش در پنجره ۱۲ ماهه، ماه جاری است.
  کاملاً قطعی و بدون شبکه — قابل تست در هارنس.
*/

export type RootCauseMover = {
  name: string
  delta: number
  current: number
  prev: number
  kind: 'up' | 'down'
}

export type RootCauseResult = {
  monthKey: string
  monthLabel: string
  prevLabel: string
  current: number
  prev: number
  delta: number
  direction: 'up' | 'down' | 'flat'
  newCustomers: { count: number; total: number }
  returning: { count: number; total: number; delta: number }
  topMovers: RootCauseMover[]
  narrative: string[]
}

const fa = (v: number) => v.toLocaleString('fa-IR')
const faC = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

type CustomerMap = Map<string, { name: string; total: number }>

export function buildRootCause(input: {
  currentMonth: { key: string; label: string }
  prevMonth: { key: string; label: string }
  currentIdx: number
  currentByCustomer: CustomerMap
  prevByCustomer: CustomerMap
  /** اولین اندیس ماه با پرداخت در پنجره ۱۲ ماهه — مبنای تشخیص مشتری جدید */
  firstPaidIdx: Map<string, number>
}): RootCauseResult | null {
  const { currentMonth, prevMonth, currentIdx, currentByCustomer, prevByCustomer, firstPaidIdx } = input

  const current = [...currentByCustomer.values()].reduce((a, x) => a + x.total, 0)
  const prev = [...prevByCustomer.values()].reduce((a, x) => a + x.total, 0)
  if (current === 0 && prev === 0) return null

  const delta = current - prev
  const direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'

  // تجزیه مشتریان فعال ماه جاری به جدید/بازگشته + محاسبه محرک‌ها
  const ids = new Set<string>([...currentByCustomer.keys(), ...prevByCustomer.keys()])
  let newCount = 0
  let newTotal = 0
  let returningCount = 0
  let returningTotal = 0
  let returningDelta = 0
  const movers: RootCauseMover[] = []

  for (const id of ids) {
    const name = currentByCustomer.get(id)?.name ?? prevByCustomer.get(id)?.name ?? '—'
    const cur = currentByCustomer.get(id)?.total ?? 0
    const prv = prevByCustomer.get(id)?.total ?? 0
    const d = cur - prv
    const isNew = firstPaidIdx.get(id) === currentIdx && cur > 0
    if (isNew) {
      newCount += 1
      newTotal += cur
    } else if (cur > 0) {
      returningCount += 1
      returningTotal += cur
      returningDelta += d
    }
    if (!isNew && d !== 0) {
      movers.push({ name, delta: d, current: cur, prev: prv, kind: d > 0 ? 'up' : 'down' })
    }
  }

  movers.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
  const topMovers = movers.slice(0, 6)
  const top = topMovers[0]

  const narrative: string[] = []
  narrative.push(
    direction === 'flat'
      ? `پرداخت ${currentMonth.label} هم‌تراز ماه قبل (${prevMonth.label}) است`
      : `پرداخت ${currentMonth.label} در برابر ${prevMonth.label} ${faC(Math.abs(delta))} تومان ${direction === 'up' ? 'رشد' : 'افت'} داشته است`,
  )
  narrative.push(
    newCount === 0
      ? 'هیچ مشتری جدیدی در این ماه پرداخت نداشته — رشد از مشتریان بازگشته آمده است'
      : `${fa(newCount)} مشتری جدید ${faC(newTotal)} تومان آورده‌اند — مشتریان بازگشته (${fa(returningCount)} نفر) ${returningDelta >= 0 ? 'رشد' : 'افت'} ${faC(Math.abs(returningDelta))} تومانی داشته‌اند`,
  )
  narrative.push(
    top
      ? `بزرگ‌ترین محرک تغییر: «${top.name}» با ${top.delta > 0 ? '+' : '−'}${faC(Math.abs(top.delta))} تومان نسبت به ماه قبل`
      : 'تغییر بین مشتریان متوسط پخش شده است — هیچ محرک غالبی وجود ندارد',
  )

  return {
    monthKey: currentMonth.key,
    monthLabel: currentMonth.label,
    prevLabel: prevMonth.label,
    current,
    prev,
    delta,
    direction,
    newCustomers: { count: newCount, total: newTotal },
    returning: { count: returningCount, total: returningTotal, delta: returningDelta },
    topMovers,
    narrative,
  }
}
