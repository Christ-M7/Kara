import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

const ASSIGNABLE_ROLES = ['ADMIN', 'ACCOUNTANT', 'OPERATOR', 'VIEWER']

async function loadMember(req: NextRequest, id: string) {
  const { org, user } = await requireOrgContext(req, 'OWNER')
  const member = await db.orgMember.findUnique({
    where: { id },
    include: { user: { select: { id: true, phone: true, name: true, status: true } } },
  })
  if (!member || member.orgId !== org.id) throw new ApiError('عضو یافت نشد', 404)
  return { member, org, user }
}

// تغییر نقش — فقط مالک سازمان
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { member, org, user } = await loadMember(req, id)
    const { role } = await readJson<{ role?: string }>(req)
    if (!role || !ASSIGNABLE_ROLES.includes(role)) throw new ApiError('نقش نامعتبر است', 400, 'BAD_ROLE')
    if (member.role === 'OWNER') throw new ApiError('نقش مالک قابل تغییر نیست', 400, 'OWNER_IMMUTABLE')

    const updated = await db.orgMember.update({
      where: { id: member.id },
      data: { role },
      include: { user: { select: { id: true, phone: true, name: true, status: true } } },
    })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'member.role_change',
      entity: 'org_member',
      entityId: member.id,
      before: { role: member.role },
      after: { role },
    })
    return jsonOk({ member: updated })
  })
}

// حذف عضو — مالک قابل حذف نیست
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { member, org, user } = await loadMember(req, id)
    if (member.role === 'OWNER') throw new ApiError('مالک سازمان قابل حذف نیست', 400, 'OWNER_IMMUTABLE')

    await db.orgMember.update({ where: { id: member.id }, data: { status: 'REMOVED' } })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'member.remove',
      entity: 'org_member',
      entityId: member.id,
      before: { role: member.role, phone: member.user.phone },
    })
    return jsonOk({ ok: true })
  })
}
