/*
  بامپ رتبهٔ مشتریان کارا (نسخه ۱۴.۰) — موتور محض تغییر رتبهٔ برترین‌ها
  ورودی: نقشهٔ مبلغ پرداخت هر مشتری به‌تفکیک اندیس ماه (خروجی موتور داده نمودارها)،
  برچسب ماه‌ها، طول پنجره (پیش‌فرض ۶ ماه) و تعداد رتبه‌ها (پیش‌فرض ۸).
  منطق: برترین‌ها بر پایهٔ جمع پرداخت پنجره انتخاب می‌شوند؛ سپس رتبهٔ هر مشتری
  در هر ماه بر پایهٔ مبلغ همان ماه محاسبه می‌شود — ماه بدون پرداخت → رتبه null
  (خروج از سکو). روایت: صعودکننده و سقوطکننده اصلی پنجره.
  کاملاً قطعی و بدون شبکه — قابل تست در هارنس.
*/

export type BumpPoint = { name: string; ranks: (number | null)[]; total: number }

export type BumpResult = {
  months: string[]
  points: BumpPoint[]
  riser: { name: string; from: number; to: number } | null
  faller: { name: string; from: number; to: number } | null
  narrative: string
}

const fa = (v: number) => v.toLocaleString('fa-IR')

export function buildCustomerBump(
  monthMaps: Map<string, { name: string; total: number }>[],
  labels: string[],
  window = 6,
  topN = 8,
): BumpResult | null {
  const n = monthMaps.length
  if (n === 0 || labels.length !== n) return null
  const startIdx = Math.max(0, n - window)
  const winLabels = labels.slice(startIdx)

  // جمع پرداخت پنجره — برای انتخاب برترین‌ها
  const totals = new Map<string, { name: string; total: number }>()
  for (let i = startIdx; i < n; i++) {
    for (const [id, row] of monthMaps[i]) {
      const cur = totals.get(id) ?? { name: row.name, total: 0 }
      cur.total += row.total
      totals.set(id, cur)
    }
  }
  if (totals.size === 0) return null

  const top = [...totals.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, topN)

  // رتبهٔ هر ماه — فقط مشتریان دارای پرداخت آن ماه رتبه می‌گیرند
  const ranks = new Map<string, (number | null)[]>()
  for (let i = startIdx; i < n; i++) {
    const sorted = [...monthMaps[i].entries()].sort((a, b) => b[1].total - a[1].total)
    for (const [id] of top) {
      const arr = ranks.get(id) ?? new Array(winLabels.length).fill(null)
      const pos = sorted.findIndex(([cid]) => cid === id)
      arr[i - startIdx] = pos >= 0 ? pos + 1 : null
      ranks.set(id, arr)
    }
  }

  const points: BumpPoint[] = top.map(([id, t]) => ({ name: t.name, ranks: ranks.get(id) ?? [], total: t.total }))

  // صعودکننده/سقوطکننده اصلی — مقایسه اولین و آخرین رتبهٔ موجود هر مشتری
  let riser: BumpResult['riser'] = null
  let faller: BumpResult['faller'] = null
  for (const p of points) {
    const first = p.ranks.find((v) => v !== null) ?? null
    const last = [...p.ranks].reverse().find((v) => v !== null) ?? null
    if (first !== null && last !== null && first !== last) {
      if (last < first && (riser === null || first - last > riser.from - riser.to)) {
        riser = { name: p.name, from: first, to: last }
      }
      if (last > first && (faller === null || last - first > faller.to - faller.from)) {
        faller = { name: p.name, from: first, to: last }
      }
    }
  }

  const narrative =
    riser && faller
      ? `«${riser.name}» از رتبه ${fa(riser.from)} به ${fa(riser.to)} صعود کرده و «${faller.name}» از ${fa(faller.from)} به ${fa(faller.to)} سقوط کرده است — تغییر سبد مشتریان برتر را با گفتگوی فروش دنبال کنید.`
      : riser
        ? `«${riser.name}» با صعود از رتبه ${fa(riser.from)} به ${fa(riser.to)} برترین تغییر سبد است.`
        : faller
          ? `«${faller.name}» با سقوط از رتبه ${fa(faller.from)} به ${fa(faller.to)} نیازمند تماس پیگیری است.`
          : 'ترکیب رتبه‌های برترین‌ها در پنجره اخیر پایدار بوده است.'

  return { months: winLabels, points, riser, faller, narrative }
}
