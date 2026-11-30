import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

const CRM_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']

async function loadCustomer(req: NextRequest, id: string) {
  const { org, user } = await requireOrgContext(req, ...CRM_ROLES)
  const customer = await db.customer.findUnique({ where: { id } })
  if (!customer || customer.orgId !== org.id) throw new ApiError('مشتری یافت نشد', 404)
  return { customer, org, user }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { customer, org, user } = await loadCustomer(req, id)
    const body = await readJson<{ name?: string; phone?: string; email?: string; note?: string }>(req)
    const before = { name: customer.name, phone: customer.phone, email: customer.email, note: customer.note }
    const updated = await db.customer.update({
      where: { id: customer.id },
      data: {
        // فیلد ارسال‌شده جایگزین می‌شود؛ رشته خالی یعنی پاک‌کردن فیلد → null (هماهنگ با POST)
        name: body.name?.trim() || customer.name,
        phone: body.phone !== undefined ? body.phone?.trim() || null : customer.phone,
        email: body.email !== undefined ? body.email?.trim() || null : customer.email,
        note: body.note !== undefined ? body.note?.trim() || null : customer.note,
      },
    })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'customer.update',
      entity: 'customer',
      entityId: customer.id,
      before,
      after: { name: updated.name, phone: updated.phone, email: updated.email, note: updated.note },
    })
    return jsonOk({ customer: updated })
  })
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { customer, org, user } = await loadCustomer(req, id)
    await db.customer.update({ where: { id: customer.id }, data: { deletedAt: new Date() } })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'customer.delete',
      entity: 'customer',
      entityId: customer.id,
      before: { name: customer.name },
    })
    return jsonOk({ ok: true })
  })
}
