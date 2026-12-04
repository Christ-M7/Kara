import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'

/*
  گزارش سنی مطالبات (دلتا ۳.۵-۳) — مطالبات باز (صادرشده/ارسال‌شده) بر اساس
  روزهای گذشته از سررسید گروه‌بندی می‌شوند: جاری / ۱-۳۰ / ۳۱-۶۰ / ۶۱-۹۰ / +۹۰.
  فاکتور بدون سررسید یا با سررسید آینده در سبد «جاری» قرار می‌گیرد.
*/

export type AgingRow = {
  customerId: string
  customerName: string
  buckets: { current: number; d1_30: number; d31_60: number; d61_90: number; d90plus: number }
  total: number
}

const DAY_MS = 24 * 60 * 60 * 1000

function agingBucket(daysLate: number): keyof Omit<AgingRow['buckets'], 'current'> | 'current' {
  if (daysLate <= 0) return 'current'
  if (daysLate <= 30) return 'd1_30'
  if (daysLate <= 60) return 'd31_60'
  if (daysLate <= 90) return 'd61_90'
  return 'd90plus'
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const invoices = await db.invoice.findMany({
      where: { orgId: org.id, status: { in: ['ISSUED', 'SENT'] } },
      select: { total: true, dueDate: true, customer: { select: { id: true, name: true } } },
      take: 2000,
      orderBy: { createdAt: 'desc' },
    })

    const now = Date.now()
    const totals = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 }
    const byCustomer = new Map<string, AgingRow>()

    for (const inv of invoices) {
      const total = Number(inv.total)
      // مبنا: سررسید؛ نبود سررسید یعنی «جاری» (هیچ‌وقت معوق حساب نمی‌شود)
      const daysLate = inv.dueDate ? Math.floor((now - inv.dueDate.getTime()) / DAY_MS) : 0
      const bucket = agingBucket(daysLate)
      totals[bucket] += total

      const row =
        byCustomer.get(inv.customer.id) ??
        ({
          customerId: inv.customer.id,
          customerName: inv.customer.name,
          buckets: { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 },
          total: 0,
        } satisfies AgingRow)
      row.buckets[bucket] += total
      row.total += total
      byCustomer.set(inv.customer.id, row)
    }

    const customers = [...byCustomer.values()].sort((a, b) => b.total - a.total)
    const grandTotal = totals.current + totals.d1_30 + totals.d31_60 + totals.d61_90 + totals.d90plus

    return jsonOk({
      totals,
      grandTotal,
      invoicesCount: invoices.length,
      customers,
    })
  })
}
