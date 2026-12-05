import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { monthWindow, last12Months } from '@/lib/jalali'
import { EXPENSE_CATEGORIES } from '@/lib/expense'

/*
  گزارش سود و زیان — دلتا ۵.۰-۴
  درآمد شناخته‌شده = فاکتورهای پرداخت‌شده در دوره (paidAt در پنجره ماه) — مبنای نقدی.
  هزینه = رکوردهای Expense با spentAt در همان پنجره.
  خروجی: جمع دوره + حاشیه سود + تفکیک دسته هزینه + سری ۱۲ ماهه برای نمودار.
*/

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const key = req.nextUrl.searchParams.get('month')
    const w = monthWindow(key)
    if (!w) throw new ApiError('پارامتر ماه نامعتبر است؛ قالب صحیح YYYY-MM', 400, 'BAD_MONTH')

    const months = last12Months()
    const windowStart = months[0].start
    const windowEnd = months[11].end

    // سری ۱۲ ماهه: درآمد (paidAt) و هزینه (spentAt) — یک کوئری برای هر جریان
    const [paidInvoices, expenseRows] = await Promise.all([
      db.invoice.findMany({
        where: { orgId: org.id, status: 'PAID', paidAt: { gte: windowStart, lt: new Date(windowEnd.getTime()) } },
        select: { paidAt: true, total: true },
        take: 20000,
      }),
      db.expense.findMany({
        where: { orgId: org.id, spentAt: { gte: windowStart, lt: new Date(windowEnd.getTime()) } },
        select: { spentAt: true, amount: true, category: true },
        take: 20000,
      }),
    ])

    const monthIndex = new Map(months.map((m, i) => [m.key, i]))
    const series = months.map((m) => ({ key: m.key, label: m.label, revenue: 0, expenses: 0, profit: 0 }))

    for (const inv of paidInvoices) {
      if (!inv.paidAt) continue
      const idx = monthIndex.get(inv.paidAt.toISOString().slice(0, 7))
      if (idx === undefined) continue
      series[idx].revenue += Number(inv.total)
    }
    for (const ex of expenseRows) {
      const idx = monthIndex.get(ex.spentAt.toISOString().slice(0, 7))
      if (idx === undefined) continue
      series[idx].expenses += Number(ex.amount)
    }
    for (const row of series) row.profit = row.revenue - row.expenses

    // تفکیک دوره انتخابی
    const startIdx = monthIndex.get(w.key)
    const selected = startIdx !== undefined ? series[startIdx] : null
    const selectedExpenses = expenseRows
      .filter((ex) => ex.spentAt >= w.start && ex.spentAt < w.end)
      .reduce((sum, ex) => sum + Number(ex.amount), 0)
    const byCategory = new Map<string, number>()
    for (const ex of expenseRows) {
      if (ex.spentAt < w.start || ex.spentAt >= w.end) continue
      byCategory.set(ex.category, (byCategory.get(ex.category) ?? 0) + Number(ex.amount))
    }
    const categories = EXPENSE_CATEGORIES.map((c) => ({ category: c, amount: byCategory.get(c) ?? 0 })).filter((c) => c.amount > 0)

    const revenue = selected?.revenue ?? 0
    const expenses = selectedExpenses
    const profit = revenue - expenses
    const marginPct = revenue > 0 ? Math.round((profit / revenue) * 100) : null

    return jsonOk({
      month: w.key,
      label: w.label,
      summary: { revenue, expenses, profit, marginPct },
      categories,
      series,
    })
  })
}
