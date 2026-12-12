/*
  موتور تجزیه رشد دوازده‌ماههٔ کارا (نسخه ۱۵.۰ — نسل هشتم چارت هوشمند)
  تغییر درآمد هر ماه به سه مؤلفهٔ رفتاری تجزیه می‌شود:
    newTotal       — پرداخت مشتریانی که این ماه نخستین پرداختشان در پنجره است
    returningTotal — پرداخت مشتریان بازگشته
    lostTotal      — پرداخت ماه قبل مشتریانی که این ماه غایب‌اند (ریزش)
  قرارداد «مشتری جدید» هم‌سو با موتور ریشه‌یابی نسخهٔ ۱۳.۰ است:
  اولین پرداخت در پنجرهٔ ۱۲ ماهه، همین ماه.
  خروجی کاملاً قطعی و تکرارپذیر — بدون هیچ وابستگی خارجی.
*/

export type GrowthMonth = { key: string; label: string }

export type GrowthDecompPoint = {
  key: string
  label: string
  total: number
  prevTotal: number
  delta: number
  newTotal: number
  returningTotal: number
  lostTotal: number
}

export type GrowthDecomposition = {
  points: GrowthDecompPoint[]
  totalNew: number
  totalReturning: number
  totalLost: number
  /** سهم مشتریان جدید از درآمد ۱۲ ماهه بر حسب درصد */
  newSharePct: number
  narrative: string[]
}

const faNum = (v: number) => v.toLocaleString('fa-IR')
const faCompact = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

function sumMonth(map: Map<string, { total: number }> | undefined): number {
  if (!map) return 0
  let s = 0
  for (const v of map.values()) s += v.total
  return s
}

/**
 * تجزیهٔ رشد ماهانه — ۱۱ نقطه (از ماه دوم پنجره تا ماه پایانی).
 * monthByCustomer: اندیس ماه → مشتریان پرداخت‌کنندهٔ همان ماه.
 * firstPaidIdx: شناسه مشتری → اندیس نخستین ماه پرداخت در پنجره.
 */
export function buildGrowthDecomposition(
  monthByCustomer: Map<number, Map<string, { name: string; total: number }>>,
  firstPaidIdx: Map<string, number>,
  months: GrowthMonth[],
): GrowthDecomposition | null {
  if (months.length < 2) return null
  const points: GrowthDecompPoint[] = []
  for (let i = 1; i < months.length; i++) {
    const cur = monthByCustomer.get(i)
    const prev = monthByCustomer.get(i - 1)
    const total = sumMonth(cur)
    const prevTotal = sumMonth(prev)
    let newTotal = 0
    if (cur) {
      for (const [cid, row] of cur) {
        if (firstPaidIdx.get(cid) === i) newTotal += row.total
      }
    }
    const returningTotal = total - newTotal
    let lostTotal = 0
    if (prev) {
      for (const [cid, row] of prev) {
        if (!cur || !cur.has(cid)) lostTotal += row.total
      }
    }
    points.push({
      key: months[i].key,
      label: months[i].label,
      total: Math.round(total),
      prevTotal: Math.round(prevTotal),
      delta: Math.round(total - prevTotal),
      newTotal: Math.round(newTotal),
      returningTotal: Math.round(returningTotal),
      lostTotal: Math.round(lostTotal),
    })
  }

  const grand = points.reduce((a, p) => a + p.total, 0)
  if (grand <= 0) return null
  const totalNew = points.reduce((a, p) => a + p.newTotal, 0)
  const totalReturning = points.reduce((a, p) => a + p.returningTotal, 0)
  const totalLost = points.reduce((a, p) => a + p.lostTotal, 0)
  const newSharePct = Math.round((totalNew / grand) * 100)

  const narrative: string[] = []
  narrative.push(
    `${faNum(newSharePct)}٪ از درآمد ۱۲ ماهه از مشتریان جدید آمده و ${faCompact(totalReturning)} تومان از مشتریان بازگشته است`,
  )
  if (totalLost > 0) {
    const worstLost = [...points].sort((a, b) => b.lostTotal - a.lostTotal)[0]
    narrative.push(
      worstLost.lostTotal > 0
        ? `بیشترین ریزش پرداخت در «${worstLost.label}» با ${faCompact(worstLost.lostTotal)} تومان رخ داده — بازتماس با مشتریان غایب همان ماه بیشترین اثر را دارد`
        : 'در پنجرهٔ ۱۲ ماهه ریزش پرداخت معناداری ثبت نشده است',
    )
  } else {
    narrative.push('در پنجرهٔ ۱۲ ماهه ریزش پرداخت معناداری ثبت نشده است — نگهداشت مشتریان سالم است')
  }
  const growthMonths = points.filter((p) => p.delta > 0).length
  narrative.push(
    growthMonths >= 6
      ? `در ${faNum(growthMonths)} از ${faNum(points.length)} ماه رشد ثبت شده — شتاب فروش پایدار است`
      : `فقط در ${faNum(growthMonths)} از ${faNum(points.length)} ماه رشد ثبت شده — بررسی فصلی‌بودن و قیف پیش‌فاکتور توصیه می‌شود`,
  )

  return { points, totalNew: Math.round(totalNew), totalReturning: Math.round(totalReturning), totalLost: Math.round(totalLost), newSharePct, narrative }
}
