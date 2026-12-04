import { randomBytes } from 'node:crypto'
import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit, logEvent } from '@/lib/audit'

/*
  لینک پرداخت عمومی فاکتور (دلتا ۴.۰-۳) — توکن ۳۲ نویسه‌ای تصادفی برای صفحه
  پرداخت بدون ورود (?pay=token). هر فاکتور یک لینک فعال دارد؛ حذف = ابطال.
  GET: ساخت یا بازگرداندن لینک فعال  DELETE: ابطال لینک فعال
*/
const LINK_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...LINK_ROLES)

    const invoice = await db.invoice.findUnique({ where: { id }, select: { id: true, orgId: true, status: true, number: true } })
    if (!invoice || invoice.orgId !== org.id) throw new ApiError('فاکتور یافت نشد', 404)
    if (invoice.status !== 'ISSUED' && invoice.status !== 'SENT') {
      throw new ApiError('لینک پرداخت فقط برای فاکتور صادرشده یا ارسال‌شده مجاز است', 400, 'BAD_STATUS')
    }

    const existing = await db.paymentLink.findFirst({
      where: { invoiceId: invoice.id, revokedAt: null },
      select: { token: true },
    })
    if (existing) {
      return jsonOk({ token: existing.token, reused: true })
    }

    const token = randomBytes(16).toString('hex')
    await db.paymentLink.create({ data: { orgId: org.id, invoiceId: invoice.id, token } })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'invoice.pay_link',
      entity: 'invoice',
      entityId: invoice.id,
      after: { invoiceNumber: invoice.number },
    })
    await logEvent('pay_link_created', org.id, user.id, { invoiceId: invoice.id })

    return jsonOk({ token, reused: false })
  })
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...LINK_ROLES)

    const invoice = await db.invoice.findUnique({ where: { id }, select: { id: true, orgId: true } })
    if (!invoice || invoice.orgId !== org.id) throw new ApiError('فاکتور یافت نشد', 404)

    const active = await db.paymentLink.findFirst({ where: { invoiceId: invoice.id, revokedAt: null } })
    if (!active) throw new ApiError('لینک پرداخت فعالی برای این فاکتور وجود ندارد', 404, 'NO_LINK')

    await db.paymentLink.update({ where: { id: active.id }, data: { revokedAt: new Date() } })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'invoice.pay_link_revoke',
      entity: 'invoice',
      entityId: invoice.id,
      after: { tokenPrefix: active.token.slice(0, 8) },
    })
    return jsonOk({ ok: true })
  })
}
