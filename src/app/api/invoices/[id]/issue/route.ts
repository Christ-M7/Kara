import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit, logEvent } from '@/lib/audit'

const INVOICE_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']

// صدور فاکتور: تخصیص شماره ترتیبی به‌ازای هر سازمان + تاریخ صدور
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...INVOICE_ROLES)

    const invoice = await db.invoice.findUnique({ where: { id }, include: { customer: { select: { name: true } } } })
    if (!invoice || invoice.orgId !== org.id) throw new ApiError('فاکتور یافت نشد', 404)
    if (invoice.status !== 'DRAFT') {
      throw new ApiError('فقط فاکتور پیش‌نویس قابل صدور است', 409, 'NOT_DRAFT')
    }

    const { number } = await db.$transaction(
      async (tx) => {
        const updatedOrg = await tx.organization.update({
          where: { id: org.id },
          data: { invoiceSeq: { increment: 1 } },
          select: { invoiceSeq: true },
        })
        const updated = await tx.invoice.update({
          where: { id: invoice.id },
          data: { status: 'ISSUED', number: updatedOrg.invoiceSeq, issueDate: new Date() },
        })
        return { number: updated.number }
      },
      { maxWait: 20_000, timeout: 20_000 },
    )

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'invoice.issue',
      entity: 'invoice',
      entityId: invoice.id,
      before: { status: 'DRAFT' },
      after: { status: 'ISSUED', number },
    })
    await logEvent('invoice_issued', org.id, user.id, { number, total: invoice.total })

    return jsonOk({ ok: true, number })
  })
}
