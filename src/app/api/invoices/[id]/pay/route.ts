import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { ledgerCustomerPayment } from '@/lib/wallet'
import { logAudit, logEvent } from '@/lib/audit'

const PAY_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT']

// ثبت پرداخت کامل مشتری به فاکتور — خارج از کیف پول سازمان، با ثبت دفترچه دوطرفه
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...PAY_ROLES)
    // بدنه اختیاری است — پیش‌فرض MOCK_GATEWAY
    let body: { method?: string } = {}
    try {
      body = await readJson<{ method?: string }>(req)
    } catch {
      body = {}
    }
    const method = body.method === 'CASH' ? 'CASH' : 'MOCK_GATEWAY'

    const invoice = await db.invoice.findUnique({ where: { id }, include: { customer: { select: { name: true } } } })
    if (!invoice || invoice.orgId !== org.id) throw new ApiError('فاکتور یافت نشد', 404)
    if (invoice.status !== 'ISSUED' && invoice.status !== 'SENT') {
      throw new ApiError('فقط فاکتور صادرب‌شده یا ارسال‌شده قابل تسویه است', 409, 'NOT_PAYABLE')
    }

    const amount = Number(invoice.total)

    await db.$transaction(
      async (tx) => {
        const txn = await tx.txn.create({
          data: {
            orgId: org.id,
            kind: 'CUSTOMER_PAYMENT',
            status: 'SUCCESS',
            amount: BigInt(amount),
            method,
            meta: JSON.stringify({ invoiceId: invoice.id, invoiceNumber: invoice.number }),
          },
        })
        await ledgerCustomerPayment(tx, org.id, txn.id, amount)
        await tx.payment.create({
          data: { orgId: org.id, invoiceId: invoice.id, method, amount: BigInt(amount), status: 'SUCCESS' },
        })
        await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'PAID', paidAt: new Date() } })
      },
      { maxWait: 20_000, timeout: 20_000 },
    )

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'invoice.payment',
      entity: 'invoice',
      entityId: invoice.id,
      after: { method, amount, invoiceNumber: invoice.number, customer: invoice.customer.name },
    })
    await logEvent('invoice_paid', org.id, user.id, { amount, method })

    return jsonOk({ ok: true, amount, method })
  })
}
