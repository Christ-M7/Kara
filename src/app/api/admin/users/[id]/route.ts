import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

const SYSTEM_ROLES = ['NONE', 'SUPERADMIN', 'FINANCE', 'SUPPORT', 'CONTENT', 'AUDITOR']

// تغییر نقش سیستمی کاربر — فقط ابرادمین (RBAC پنل ادمین)
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const actor = await requireUser(req)
    requireSystemRole(actor, 'SUPERADMIN')
    const { systemRole } = await readJson<{ systemRole?: string }>(req)
    if (!systemRole || !SYSTEM_ROLES.includes(systemRole)) {
      throw new ApiError('نقش سیستمی نامعتبر است', 400, 'BAD_ROLE')
    }
    if (id === actor.id && systemRole !== 'SUPERADMIN') {
      throw new ApiError('ابرادمین نمی‌تواند نقش خودش را تنزل دهد', 400, 'SELF_DEMOTE')
    }
    const target = await db.user.findUnique({ where: { id } })
    if (!target) throw new ApiError('کاربر یافت نشد', 404)

    const updated = await db.user.update({ where: { id }, data: { systemRole } })
    await logAudit({
      actorId: actor.id,
      action: 'admin.role_change',
      entity: 'user',
      entityId: id,
      before: { systemRole: target.systemRole },
      after: { systemRole },
    })
    return jsonOk({ user: { id: updated.id, systemRole: updated.systemRole } })
  })
}
