import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { rateLimit, clientIp } from '@/lib/rate-limit'
import { ledgerCustomerPayment } from '@/lib/wallet'
import { logAudit, logEvent } from '@/lib/audit'

/*
  API عمومی صفحه پرداخت لینک (دلتا ۴.۰-۳) — بدون احراز هویت، فقط با توکن.
  GET: اطلاعات عمومی فاکتور (بدون داده حساس سازمان) برای رندر صفحه پرداخت.
  POST: شبیه‌ساز پرداخت درگاه مشتری — اتمیک و idempotent؛ فقط فاکتور
  صادرشده/ارسال‌شده پرداخت‌نشده؛ محدود نرخ روی توکن+IP.
*/
type Ctx = { params: Promise<{ token: string }> }

async function loadLink(token: string) {
  const link = await db.paymentLink.findUnique({
    where: { token },
    include: {
      invoice: {
        include: {
          items: true,
          customer: { select: { name: true } },
        },
      },
      org: { select: { name: true, status: true } },
    },
  })
  if (!link || link.revokedAt) throw new ApiError('لینک پرداخت معتبر نیست', 404, 'BAD_LINK')
  if (link.org.status === 'SUSPENDED') throw new ApiError('دسترسی موقتاً غیرفعال است', 403, 'ORG_SUSPENDED')
  return link
}

export async function GET(req: NextRequest, ctx: Ctx) {
  return handle(async () => {
    const { token } = await ctx.params
    const rl = rateLimit(`pubpay:${clientIp(req)}`, 60, 60_000)
    if (!rl.allowed) throw new ApiError('درخواست‌های بیش از حد مجاز', 429, 'RATE_LIMITED')

    const link = await loadLink(token)
    const inv = link.invoice
    return jsonOk({
      orgName: link.org.name,
      invoiceNumber: inv.number,
      status: inv.status,
      customerName: inv.customer.name,
      dueDate: inv.dueDate,
      items: inv.items.map((it) => ({ description: it.description, quantity: it.quantity, unitPrice: Number(it.unitPrice), total: Number(it.total) })),
      subtotal: Number(inv.subtotal),
      taxRate: inv.taxRate,
      taxAmount: Number(inv.taxAmount),
      total: Number(inv.total),
    })
  })
}

export async function POST(req: NextRequest, ctx: Ctx) {
  return handle(async () => {
    const { token } = await ctx.params
    const rl = rateLimit(`pubpay-post:${clientIp(req)}:${token.slice(0, 8)}`, 5, 60_000)
    if (!rl.allowed) throw new ApiError('درخواست‌های پرداخت بیش از حد مجاز', 429, 'RATE_LIMITED')

    const link = await loadLink(token)
    const invoice = link.invoice
    if (invoice.status === 'PAID') {
      throw new ApiError('این فاکتور قبلاً تسویه شده است', 409, 'ALREADY_PAID')
    }
    if (invoice.status !== 'ISSUED' && invoice.status !== 'SENT') {
      throw new ApiError('این فاکتور در حال حاضر قابل پرداخت نیست', 409, 'NOT_PAYABLE')
    }

    const amount = Number(invoice.total)
    const method = 'MOCK_GATEWAY'

    await db.$transaction(
      async (tx) => {
        const txn = await tx.txn.create({
          data: {
            orgId: link.orgId,
            kind: 'CUSTOMER_PAYMENT',
            status: 'SUCCESS',
            amount: BigInt(amount),
            method,
            meta: JSON.stringify({ invoiceId: invoice.id, invoiceNumber: invoice.number, via: 'PUBLIC_LINK' }),
          },
        })
        await ledgerCustomerPayment(tx, link.orgId, txn.id, amount)
        await tx.payment.create({
          data: { orgId: link.orgId, invoiceId: invoice.id, method, amount: BigInt(amount), status: 'SUCCESS' },
        })
        await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'PAID', paidAt: new Date() } })
      },
      { maxWait: 20_000, timeout: 20_000 },
    )

    await logAudit({
      actorId: null,
      orgId: link.orgId,
      action: 'invoice.payment_public',
      entity: 'invoice',
      entityId: invoice.id,
      after: { method, amount, invoiceNumber: invoice.number, via: 'PUBLIC_LINK' },
    })
    await logEvent('invoice_paid_public', link.orgId, null, { invoiceId: invoice.id, amount, method })

    return jsonOk({ ok: true, amount, method })
  })
}
