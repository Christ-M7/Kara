import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { last12Months } from '@/lib/jalali'
import { computeForecast } from '@/lib/forecast'
import { logEvent } from '@/lib/audit'

/*
  موتور داده نمودارها (نسخه ۶.۰) — یک نقطه خروجی برای کل «موتور بصری هوشمند» کارا.
  طراحی: یک کوئری سبک فاکتور + یک کوئری هزینه + کیف پول + پیش‌بینی، هر چهار در
  Promise.all؛ سپس تجمیع تک‌گذری درون حافظه (همان قرارداد take محدود گزارش‌های قبلی).
  قرارداد وضعیت‌ها: QUOTE | DRAFT | ISSUED | SENT | PAID | CANCELED
  مبناها: صادرشده = وضعیت جریان درآمد با (issueDate ?? createdAt)؛ پرداخت‌شده = PAID با paidAt؛
  مالیات دوره = وضعیت ISSUED|SENT|PAID با issueDate (هم‌سو با گزارش VAT).
*/

const DAY_MS = 24 * 60 * 60 * 1000
// وضعیت‌های ورودی نمودار روزانه/ماهانه — پیشفاکتور و ابطال‌شده خارج از جریان درآمد
const FLOW_STATUSES = ['ISSUED', 'SENT', 'PAID'] as const

// برچسب کوتاه روز شمسی — برای محور روزهای نمودار
function faDayLabel(d: Date): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'short' }).format(d)
  } catch {
    return d.toISOString().slice(5, 10)
  }
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const now = new Date()
    const months = last12Months(now)
    const windowStart = months[0].start
    const d30 = new Date(now.getTime() - 30 * DAY_MS)
    const d60 = new Date(now.getTime() - 60 * DAY_MS)

    const [invoices, expenseRows, wallet, forecast] = await Promise.all([
      // یک کوئری برای همه‌ی تجمیع‌ها — سقف ۲۰۰۰۰ هم‌سو با گزارش سود و زیان
      db.invoice.findMany({
        where: { orgId: org.id, status: { not: 'QUOTE' } },
        select: {
          status: true,
          total: true,
          taxAmount: true,
          createdAt: true,
          issueDate: true,
          paidAt: true,
          dueDate: true,
          customer: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 20000,
      }),
      db.expense.findMany({
        where: { orgId: org.id, spentAt: { gte: windowStart } },
        select: { category: true, amount: true },
        take: 20000,
      }),
      db.wallet.findUnique({ where: { orgId: org.id } }),
      computeForecast(org.id),
    ])

    // ─── ظرف‌های تجمیع ───
    const monthIndex = new Map(months.map((m, i) => [m.key, i]))
    const monthly = months.map((m) => ({
      key: m.key,
      label: m.label,
      issuedCount: 0,
      issuedTotal: 0,
      paidCount: 0,
      paidTotal: 0,
    }))

    // ظرف روزانه ۳۰ روز — کلید YYYY-MM-DD
    const dayKeys: string[] = []
    const dayIndex = new Map<string, number>()
    for (let i = 29; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i))
      const key = d.toISOString().slice(0, 10)
      dayKeys.push(key)
      dayIndex.set(key, 29 - i)
    }
    const daily = dayKeys.map((key) => ({ key, label: faDayLabel(new Date(key + 'T00:00:00Z')), issued: 0, paid: 0 }))

    // ترکیب وضعیت — تعداد و جمع مبلغ هر وضعیت
    const statusMap = new Map<string, { count: number; total: number }>()

    // مطالبات سنی — جاری/۱-۳۰/۳۱-۶۰/۶۱-۹۰/+۹۰
    const agingTotals = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 }
    const agingByCustomer = new Map<string, { customerId: string; name: string; total: number }>()

    // مالیات ماهانه — ظرف مستقل هم‌سو با گزارش VAT
    const vatMonthlyMap = new Map<string, number>()

    // مشتریان برتر بر پایه پرداخت ۱۲ ماه
    const paidByCustomer = new Map<string, { customerId: string; name: string; paidTotal: number; paidCount: number }>()

    // KPIها
    let unpaidTotal = 0
    let unpaidCount = 0
    let overdueTotal = 0
    let overdueCount = 0
    let paid30 = 0
    let paidPrev30 = 0
    let paidSamplesSum = 0
    let paidSamplesCount = 0

    for (const inv of invoices) {
      const total = Number(inv.total)

      // ترکیب وضعیت (کل تاریخ سازمان در سقف ۲۰هزار)
      const st = statusMap.get(inv.status) ?? { count: 0, total: 0 }
      st.count += 1
      st.total += total
      statusMap.set(inv.status, st)

      // معوق و مطالبات باز
      if (inv.status === 'ISSUED' || inv.status === 'SENT') {
        unpaidTotal += total
        unpaidCount += 1
        const daysLate = inv.dueDate ? Math.floor((now.getTime() - inv.dueDate.getTime()) / DAY_MS) : 0
        const bucket =
          daysLate <= 0 ? 'current' : daysLate <= 30 ? 'd1_30' : daysLate <= 60 ? 'd31_60' : daysLate <= 90 ? 'd61_90' : 'd90plus'
        agingTotals[bucket as keyof typeof agingTotals] += total
        const row = agingByCustomer.get(inv.customer.id) ?? {
          customerId: inv.customer.id,
          name: inv.customer.name,
          total: 0,
        }
        row.total += total
        agingByCustomer.set(inv.customer.id, row)
        if (daysLate > 0) {
          overdueTotal += total
          overdueCount += 1
        }
      }

      // پرداخت‌شده — ماهانه/روزانه/مشتریان برتر/میانگین وصول
      if (inv.status === 'PAID' && inv.paidAt) {
        const mKey = inv.paidAt.toISOString().slice(0, 7)
        const mIdx = monthIndex.get(mKey)
        if (mIdx !== undefined) {
          monthly[mIdx].paidCount += 1
          monthly[mIdx].paidTotal += total
        }
        const dKey = inv.paidAt.toISOString().slice(0, 10)
        const dIdx = dayIndex.get(dKey)
        if (dIdx !== undefined) daily[dIdx].paid += total

        const t = inv.paidAt.getTime()
        if (t >= d30.getTime()) paid30 += total
        else if (t >= d60.getTime()) paidPrev30 += total

        // میانگین روز وصول — سقف ۱۲۰ روز برای نمونه‌های پرنویز
        const start = inv.issueDate ?? inv.createdAt
        const days = Math.round((t - start.getTime()) / DAY_MS)
        if (days >= 0) {
          paidSamplesSum += Math.min(days, 120)
          paidSamplesCount += 1
        }

        if (t >= windowStart.getTime()) {
          const cRow = paidByCustomer.get(inv.customer.id) ?? {
            customerId: inv.customer.id,
            name: inv.customer.name,
            paidTotal: 0,
            paidCount: 0,
          }
          cRow.paidTotal += total
          cRow.paidCount += 1
          paidByCustomer.set(inv.customer.id, cRow)
        }
      }

      // صادرشده — وضعیت جریان درآمد با مبنای (issueDate ?? createdAt)
      if ((FLOW_STATUSES as readonly string[]).includes(inv.status)) {
        const effectiveIssue = inv.issueDate ?? inv.createdAt
        const mKey = effectiveIssue.toISOString().slice(0, 7)
        const mIdx = monthIndex.get(mKey)
        if (mIdx !== undefined) {
          monthly[mIdx].issuedCount += 1
          monthly[mIdx].issuedTotal += total
        }
        const dKey = effectiveIssue.toISOString().slice(0, 10)
        const dIdx = dayIndex.get(dKey)
        if (dIdx !== undefined) daily[dIdx].issued += total

        // مالیات دوره‌ای — هم‌سو با گزارش VAT (فقط با issueDate واقعی)
        if (inv.issueDate) {
          const vKey = inv.issueDate.toISOString().slice(0, 7)
          const vIdx = monthIndex.get(vKey)
          if (vIdx !== undefined) {
            vatMonthlyMap.set(vKey, (vatMonthlyMap.get(vKey) ?? 0) + Number(inv.taxAmount))
          }
        }
      }
    }

    // ─── خروجی‌ها ───
    const statusOrder = ['QUOTE', 'DRAFT', 'ISSUED', 'SENT', 'PAID', 'CANCELED']
    const statusCounts = statusOrder
      .filter((s) => statusMap.has(s))
      .map((s) => ({ status: s, count: statusMap.get(s)!.count, total: statusMap.get(s)!.total }))

    // نرخ وصول و درصد تغییر هر ماه
    let prevPaidTotal: number | null = null
    const monthly12 = monthly.map((m) => {
      const collectionPct = m.issuedTotal > 0 ? Math.round((m.paidTotal / m.issuedTotal) * 100) : null
      const deltaPct =
        prevPaidTotal !== null && prevPaidTotal > 0
          ? Math.round(((m.paidTotal - prevPaidTotal) / prevPaidTotal) * 100)
          : null
      prevPaidTotal = m.paidTotal
      return { ...m, collectionPct, deltaPct }
    })

    const vat12 = months.map((m) => ({
      key: m.key,
      label: m.label,
      taxSum: vatMonthlyMap.get(m.key) ?? 0,
      totalSum: 0,
    }))

    const topCustomers = [...paidByCustomer.values()].sort((a, b) => b.paidTotal - a.paidTotal).slice(0, 8)

    const expenseByCat = new Map<string, number>()
    for (const ex of expenseRows) expenseByCat.set(ex.category, (expenseByCat.get(ex.category) ?? 0) + Number(ex.amount))
    const expenseCategories = [...expenseByCat.entries()]
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount)

    const agingTop = [...agingByCustomer.values()].sort((a, b) => b.total - a.total).slice(0, 5)
    const agingGrand = agingTotals.current + agingTotals.d1_30 + agingTotals.d31_60 + agingTotals.d61_90 + agingTotals.d90plus

    // ماه بهترین پرداخت — برای روایت هوشمند
    const best = monthly12.reduce<{ label: string; total: number }>(
      (acc, m) => (m.paidTotal > acc.total ? { label: m.label, total: m.paidTotal } : acc),
      { label: '', total: 0 },
    )

    const paidDeltaPct = paidPrev30 > 0 ? Math.round(((paid30 - paidPrev30) / paidPrev30) * 100) : null
    const issuedTotal12 = monthly12.reduce((acc, m) => acc + m.issuedTotal, 0)
    const paidTotal12 = monthly12.reduce((acc, m) => acc + m.paidTotal, 0)

    void logEvent('charts_viewed', org.id)

    return jsonOk({
      daily30: daily,
      monthly12,
      statusCounts,
      topCustomers,
      expenseCategories,
      aging: { totals: agingTotals, grandTotal: agingGrand, count: unpaidCount, top: agingTop },
      vat12,
      forecast,
      kpis: {
        walletBalance: Number(wallet?.balance ?? 0),
        unpaidTotal,
        unpaidCount,
        overdueTotal,
        overdueCount,
        paid30d: paid30,
        paid30dPrev: paidPrev30,
        paidDeltaPct,
        avgDaysToPay: paidSamplesCount > 0 ? Math.round(paidSamplesSum / paidSamplesCount) : null,
        collectionRatePct: issuedTotal12 > 0 ? Math.round((paidTotal12 / issuedTotal12) * 100) : null,
        bestMonthLabel: best.label || null,
        bestMonthTotal: best.total,
      },
    })
  })
}
