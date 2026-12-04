import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'

/*
  خلاصه حساب مشتری (دلتا ۴.۰-۶) — فاکتورها + پرداخت‌ها + مانده باز مشتری.
  مانده باز = جمع فاکتورهای صادرشده/ارسال‌شده پرداخت‌نشده.
  برای همه اعضای سازمان (سطح دسترسی مشاهده).
*/
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org } = await requireOrgContext(req)

    const customer = await db.customer.findUnique({ where: { id } })
    if (!customer || customer.orgId !== org.id) throw new ApiError('مشتری یافت نشد', 404)

    const [invoices, payments] = await Promise.all([
      db.invoice.findMany({
        where: { orgId: org.id, customerId: id, status: { not: 'QUOTE' } },
        orderBy: { createdAt: 'desc' },
        take: 500,
        select: {
          id: true, number: true, status: true, total: true, taxRate: true,
          taxAmount: true, subtotal: true, issueDate: true, dueDate: true, paidAt: true, createdAt: true,
        },
      }),
      db.payment.findMany({
        where: { orgId: org.id, invoice: { customerId: id } },
        orderBy: { paidAt: 'desc' },
        take: 500,
        select: { id: true, invoiceId: true, method: true, amount: true, paidAt: true },
      }),
    ])

    const openBalance = invoices
      .filter((inv) => inv.status === 'ISSUED' || inv.status === 'SENT')
      .reduce((a, b) => a + Number(b.total), 0)
    const paidTotal = invoices.filter((inv) => inv.status === 'PAID').reduce((a, b) => a + Number(b.total), 0)
    const invoicedTotal = invoices.reduce((a, b) => a + Number(b.total), 0)

    return jsonOk({
      customer: { id: customer.id, name: customer.name, phone: customer.phone },
      invoices,
      payments,
      summary: { openBalance, paidTotal, invoicedTotal, invoicesCount: invoices.length, paymentsCount: payments.length },
    })
  })
}
