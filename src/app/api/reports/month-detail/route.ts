import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logEvent } from '@/lib/audit'
import { last12Months } from '@/lib/jalali'

/*
  جزئیات یک ماه — drill-down تعاملی روند درآمد (نسخه ۱۵.۰ — نسل هشتم)
  کلیک روی هر ماه نمودار → همین مسیر با کلید YYYY-MM فراخوانی می‌شود و
  خلاصهٔ مبلغ/شمارش + ترکیب وضعیت + برترین‌ها + فهرست فاکتورهای همان ماه را
  می‌دهد. مبنا هم‌سو با موتور چارت است: صادرشده = issueDate ?? createdAt
  (پیش‌فاکتور و ابطال‌شده خارج از جریان) و پرداخت = PAID با paidAt.
  نسخه ۱۶.۰ — رفع باگ برترین‌های ماه: کوئری فقط name مشتری را برمی‌گزید ولی
  کلید تجمیع customer.id بود — select به { id, name } گسترش یافت.
*/

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

const faNum = (v: number) => v.toLocaleString('fa-IR')

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const key = req.nextUrl.searchParams.get('month') ?? ''
    if (!MONTH_RE.test(key)) {
      throw new ApiError('کلید ماه نامعتبر است — قالب درست: YYYY-MM', 400, 'BAD_MONTH')
    }
    const year = Number(key.slice(0, 4))
    const month = Number(key.slice(5, 7))
    // ماه آینده یا خیلی عقب → رد صریح (پنجرهٔ مجاز: ۲۴ ماه اخیر تا ماه جاری)
    const now = new Date()
    const start = new Date(Date.UTC(year, month - 1, 1))
    const end = new Date(Date.UTC(year, month, 1))
    if (
      end.getTime() > Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) ||
      start.getTime() < Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 23, 1)
    ) {
      throw new ApiError('ماه درخواستی خارج از پنجرهٔ مجاز ۲۴ ماهه است', 400, 'MONTH_OUT_OF_RANGE')
    }

    const rows = await db.invoice.findMany({
      where: {
        orgId: org.id,
        status: { not: 'QUOTE' },
        OR: [
          { issueDate: { gte: start, lt: end } },
          { issueDate: null, createdAt: { gte: start, lt: end } },
        ],
      },
      select: {
        id: true,
        number: true,
        status: true,
        total: true,
        issueDate: true,
        createdAt: true,
        paidAt: true,
        dueDate: true,
        customer: { select: { id: true, name: true } },
      },
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
      take: 2000,
    })

    let issuedTotal = 0
    let paidTotal = 0
    let paidCount = 0
    const statusMap = new Map<string, number>()
    const byCustomer = new Map<string, { name: string; total: number }>()
    for (const inv of rows) {
      const total = Number(inv.total)
      issuedTotal += total
      statusMap.set(inv.status, (statusMap.get(inv.status) ?? 0) + 1)
      if (inv.status === 'PAID' && inv.paidAt && inv.paidAt >= start && inv.paidAt < end) {
        paidTotal += total
        paidCount += 1
      }
      const cRow = byCustomer.get(inv.customer.id) ?? { name: inv.customer.name, total: 0 }
      cRow.total += total
      byCustomer.set(inv.customer.id, cRow)
    }

    const label =
      last12Months(now).find((m) => m.key === key)?.label ??
      new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', year: 'numeric' }).format(start)

    void logEvent('month_detail_viewed', org.id, undefined, { month: key })

    return jsonOk({
      month: key,
      label,
      issuedTotal,
      issuedCount: rows.length,
      paidTotal,
      paidCount,
      collectionPct: issuedTotal > 0 ? Math.round((paidTotal / issuedTotal) * 100) : null,
      statusCounts: [...statusMap.entries()].map(([status, count]) => ({ status, count })),
      topCustomers: [...byCustomer.values()].sort((a, b) => b.total - a.total).slice(0, 5),
      invoices: rows.slice(0, 25).map((inv) => ({
        id: inv.id,
        number: inv.number,
        status: inv.status,
        total: Number(inv.total),
        issueDate: (inv.issueDate ?? inv.createdAt).toISOString(),
        paidAt: inv.paidAt?.toISOString() ?? null,
        dueDate: inv.dueDate?.toISOString() ?? null,
        customerName: inv.customer.name,
      })),
      summaryLine: `${faNum(rows.length)} فاکتور در «${label}» صادر شد`,
    })
  })
}
