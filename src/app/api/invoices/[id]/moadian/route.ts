import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { assertMoadianAllowed } from '@/lib/entitlements'
import { getMoadianAdapter } from '@/lib/adapters/moadian'
import { logAudit, logEvent } from '@/lib/audit'

const INVOICE_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']

// ارسال فاکتور صادرب‌شده به سامانه مؤدیان از طریق لایه انتزاعی آداپتر
// (در MVP: آداپتر Mock؛ در عملیات: واسط دارای مجوز — بدون تغییر فراخوان)
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...INVOICE_ROLES)

    const invoice = await db.invoice.findUnique({
      where: { id },
      include: { customer: { select: { name: true } } },
    })
    if (!invoice || invoice.orgId !== org.id) throw new ApiError('فاکتور یافت نشد', 404)
    if (invoice.status === 'SENT') throw new ApiError('این فاکتور قبلاً به مؤدیان ارسال شده است', 409, 'ALREADY_SENT')
    if (invoice.status !== 'ISSUED') {
      throw new ApiError('فقط فاکتور صادرب‌شده قابل ارسال به مؤدیان است', 409, 'NOT_ISSUED')
    }
    if (invoice.number === null) throw new ApiError('فاکتور فاقد شماره است', 409, 'NO_NUMBER')

    await assertMoadianAllowed(org.id)

    const adapter = getMoadianAdapter()
    const result = await adapter.sendInvoice({
      invoiceNumber: invoice.number,
      customerName: invoice.customer.name,
      subtotal: Number(invoice.subtotal),
      taxAmount: Number(invoice.taxAmount),
      total: Number(invoice.total),
      issueDate: invoice.issueDate ?? invoice.createdAt,
    })

    await db.invoice.update({
      where: { id: invoice.id },
      data: { status: 'SENT', moadianRef: result.ref, moadianStatus: result.status, moadianSentAt: new Date() },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'invoice.send_moadian',
      entity: 'invoice',
      entityId: invoice.id,
      after: { moadianRef: result.ref, adapter: adapter.name },
    })
    await logEvent('invoice_sent_moadian', org.id, user.id, { number: invoice.number, ref: result.ref })

    return jsonOk({ moadianRef: result.ref, moadianStatus: result.status })
  })
}
