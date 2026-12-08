import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { healthScore, type HealthInput } from '@/lib/smart'

/*
  امتیاز سلامت مشتری (نسخه ۹.۰) — موتور امتیازدهی هوشمند CRM
  هر مشتری فعال: چهار مؤلفه وزنی (فعالیت اخیر ۳۰٪، تکرار خرید ۲۵٪، ارزش پرداخت ۲۵٪،
  نظم پرداخت ۲۰٪) − جریمه ریسک سررسیدگذشته (سقف ۴۰) → امتیاز ۰ تا ۱۰۰ با کلاس فارسی.
  یک کوئری فاکتور (سقف ۲۰۰۰۰ هم‌سو با سایر گزارش‌ها) + تجمیع تک‌گذری درون حافظه.
*/

const DAY_MS = 24 * 60 * 60 * 1000

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const now = new Date()
    const windowStart = new Date(now.getTime() - 365 * DAY_MS)

    const [customers, invoices] = await Promise.all([
      db.customer.findMany({
        where: { orgId: org.id, deletedAt: null },
        select: { id: true, name: true },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      }),
      db.invoice.findMany({
        where: { orgId: org.id, status: { not: 'QUOTE' } },
        select: {
          customerId: true,
          status: true,
          total: true,
          issueDate: true,
          createdAt: true,
          dueDate: true,
          paidAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 20000,
      }),
    ])

    // ظرف تجمیع هر مشتری
    const agg = new Map<string, { paidCount12: number; paidTotal12: number; lastPaidAt: Date | null; payDaysSum: number; payDaysCount: number; openTotal: number; overdueTotal: number; billedTotal: number }>()
    const get = (cid: string) => {
      let row = agg.get(cid)
      if (!row) {
        row = { paidCount12: 0, paidTotal12: 0, lastPaidAt: null, payDaysSum: 0, payDaysCount: 0, openTotal: 0, overdueTotal: 0, billedTotal: 0 }
        agg.set(cid, row)
      }
      return row
    }

    for (const inv of invoices) {
      const total = Number(inv.total)
      const row = get(inv.customerId)
      row.billedTotal += total

      // مانده باز و سررسیدگذشته — فقط ISSUED/SENT
      if (inv.status === 'ISSUED' || inv.status === 'SENT') {
        row.openTotal += total
        if (inv.dueDate && inv.dueDate.getTime() < now.getTime()) row.overdueTotal += total
      }

      // پرداخت ۱۲ ماه اخیر — مبنای نقدی paidAt
      if (inv.status === 'PAID' && inv.paidAt && inv.paidAt >= windowStart) {
        row.paidCount12 += 1
        row.paidTotal12 += total
        if (row.lastPaidAt === null || inv.paidAt > row.lastPaidAt) row.lastPaidAt = inv.paidAt
        const start = inv.issueDate ?? inv.createdAt
        const days = Math.round((inv.paidAt.getTime() - start.getTime()) / DAY_MS)
        if (days >= 0) {
          row.payDaysSum += Math.min(days, 120)
          row.payDaysCount += 1
        }
      }
    }

    // میانگین سازمان — مبنای مقایسه نظم پرداخت و ارزش پرداخت
    const rowsRaw = [...agg.values()]
    const orgAvgPaidTotal = rowsRaw.length > 0 ? rowsRaw.reduce((a, r) => a + r.paidTotal12, 0) / rowsRaw.length : 0
    const paySamples = rowsRaw.filter((r) => r.payDaysCount > 0)
    const orgAvgDaysToPay =
      paySamples.length > 0 ? paySamples.reduce((a, r) => a + r.payDaysSum / r.payDaysCount, 0) / paySamples.length : null

    // امتیاز هر مشتری — مشتریان بدون هیچ فاکتوری هم امتیاز می‌گیرند (روز شمرده نمی‌شود)
    const rows = customers.map((c) => {
      const row = agg.get(c.id)
      const daysSinceLastPaid = row?.lastPaidAt ? Math.floor((now.getTime() - row.lastPaidAt.getTime()) / DAY_MS) : null
      const input: HealthInput = {
        daysSinceLastPaid,
        paidCount12: row?.paidCount12 ?? 0,
        paidTotal12: row?.paidTotal12 ?? 0,
        avgDaysToPay: row && row.payDaysCount > 0 ? Math.round(row.payDaysSum / row.payDaysCount) : null,
        orgAvgDaysToPay: orgAvgDaysToPay === null ? null : Math.round(orgAvgDaysToPay),
        openTotal: row?.openTotal ?? 0,
        overdueTotal: row?.overdueTotal ?? 0,
        orgAvgPaidTotal,
      }
      const hs = healthScore(input)
      return {
        customerId: c.id,
        name: c.name,
        score: hs.score,
        grade: hs.grade,
        components: hs.components,
        riskPenalty: hs.riskPenalty,
        daysSinceLastPaid,
        paidCount12: input.paidCount12,
        paidTotal12: input.paidTotal12,
        openTotal: input.openTotal,
        overdueTotal: input.overdueTotal,
        avgDaysToPay: input.avgDaysToPay,
      }
    })

    // مرتب‌سازی: کم‌امتیازترین‌ها اول — کاربر حرفه‌ای باید ریسک‌ها را فوری ببیند
    rows.sort((a, b) => a.score - b.score || b.paidTotal12 - a.paidTotal12)

    const summary = {
      excellent: rows.filter((r) => r.grade === 'excellent').length,
      good: rows.filter((r) => r.grade === 'good').length,
      watch: rows.filter((r) => r.grade === 'watch').length,
      critical: rows.filter((r) => r.grade === 'critical').length,
      avgScore: rows.length > 0 ? Math.round(rows.reduce((a, r) => a + r.score, 0) / rows.length) : null,
    }

    return jsonOk({ rows, summary })
  })
}
