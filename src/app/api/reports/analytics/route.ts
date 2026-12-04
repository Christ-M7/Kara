import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'

/*
  گزارش تحلیلی سازمان (دلتا ۴.۰-۵) — ۱۲ ماه اخیر:
  تعداد و مبلغ صادرشده/پرداخت‌شده هر ماه + ۵ مشتری برتر بر پایه پرداخت +
  میانگین روز وصول + نرخ وصول (پرداخت‌شده ÷ صادرشده).
  ماه‌ها با تقویم هجری شمسی برچسب‌گذاری می‌شوند (Intl fa-IR persian calendar).
*/

type MonthRow = {
  key: string // YYYY-MM
  label: string // نام ماه شمسی + سال
  issuedCount: number
  issuedTotal: number
  paidCount: number
  paidTotal: number
  overdueCount: number
  overdueTotal: number
}

const DAY_MS = 24 * 60 * 60 * 1000

function jalaliLabel(d: Date): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', year: 'numeric' }).format(d)
  } catch {
    return d.toISOString().slice(0, 7)
  }
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const now = new Date()

    // ۱۲ ماه اخیر — مرز ماه‌ها UTC
    const monthKeys: string[] = []
    const monthStarts: Date[] = []
    for (let i = 11; i >= 0; i--) {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
      monthStarts.push(start)
      monthKeys.push(start.toISOString().slice(0, 7))
    }
    const windowStart = monthStarts[0]
    const windowEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))

    const [issued, paid, overdueAgg, topPaid, paidSamples] = await Promise.all([
      db.invoice.findMany({
        where: { orgId: org.id, issueDate: { gte: windowStart, lt: windowEnd }, status: { not: 'QUOTE' } },
        select: { issueDate: true, total: true },
        take: 5000,
      }),
      db.invoice.findMany({
        where: { orgId: org.id, paidAt: { gte: windowStart, lt: windowEnd }, status: 'PAID' },
        select: { paidAt: true, total: true, issueDate: true, createdAt: true },
        take: 5000,
      }),
      db.invoice.aggregate({
        where: { orgId: org.id, status: { in: ['ISSUED', 'SENT'] }, dueDate: { lt: now } },
        _sum: { total: true },
        _count: { _all: true },
      }),
      db.invoice.findMany({
        where: { orgId: org.id, status: 'PAID', paidAt: { gte: windowStart } },
        select: { total: true, customer: { select: { id: true, name: true } } },
        take: 5000,
      }),
      db.invoice.findMany({
        where: { orgId: org.id, status: 'PAID', paidAt: { gte: new Date(now.getTime() - 180 * DAY_MS) } },
        select: { issueDate: true, createdAt: true, paidAt: true },
        take: 1000,
      }),
    ])

    const rows: MonthRow[] = monthKeys.map((key, idx) => ({
      key,
      label: jalaliLabel(monthStarts[idx]),
      issuedCount: 0,
      issuedTotal: 0,
      paidCount: 0,
      paidTotal: 0,
      overdueCount: 0,
      overdueTotal: 0,
    }))
    const indexByKey = new Map(monthKeys.map((k, i) => [k, i]))

    for (const inv of issued) {
      if (!inv.issueDate) continue
      const idx = indexByKey.get(inv.issueDate.toISOString().slice(0, 7))
      if (idx === undefined) continue
      rows[idx].issuedCount += 1
      rows[idx].issuedTotal += Number(inv.total)
    }
    for (const inv of paid) {
      const idx = indexByKey.get(inv.paidAt!.toISOString().slice(0, 7))
      if (idx === undefined) continue
      rows[idx].paidCount += 1
      rows[idx].paidTotal += Number(inv.total)
    }

    // ۵ مشتری برتر بر پایه درآمد پرداخت‌شده در پنجره
    const byCustomer = new Map<string, { name: string; paidTotal: number; paidCount: number }>()
    for (const inv of topPaid) {
      const cur = byCustomer.get(inv.customer.id) ?? { name: inv.customer.name, paidTotal: 0, paidCount: 0 }
      cur.paidTotal += Number(inv.total)
      cur.paidCount += 1
      byCustomer.set(inv.customer.id, cur)
    }
    const topCustomers = [...byCustomer.entries()]
      .map(([customerId, v]) => ({ customerId, ...v }))
      .sort((a, b) => b.paidTotal - a.paidTotal)
      .slice(0, 5)

    // میانگین روز وصول (۱۸۰ روز اخیر، سقف ۱۲۰ روز در نمونه)
    const samples = paidSamples
      .map((inv) => Math.round((inv.paidAt!.getTime() - (inv.issueDate ?? inv.createdAt).getTime()) / DAY_MS))
      .filter((d) => d >= 0)
      .map((d) => Math.min(d, 120))
    const avgDaysToPay =
      samples.length > 0 ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length) : null

    // نرخ وصول: مبلغ پرداخت‌شده پنجره ÷ مبلغ صادرشده پنجره (صفر بدون صادرشده)
    const issuedTotalSum = issued.reduce((a, b) => a + Number(b.total), 0)
    const paidTotalSum = paid.reduce((a, b) => a + Number(b.total), 0)
    const collectionRatePct = issuedTotalSum > 0 ? Math.round((paidTotalSum / issuedTotalSum) * 100) : null

    return jsonOk({
      months: rows,
      topCustomers,
      avgDaysToPay,
      collectionRatePct,
      overdueTotal: Number(overdueAgg._sum.total ?? BigInt(0)),
      overdueCount: overdueAgg._count._all,
      issuedTotalSum,
      paidTotalSum,
    })
  })
}
