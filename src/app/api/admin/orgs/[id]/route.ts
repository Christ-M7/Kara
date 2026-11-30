import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

// تعلیق/فعال‌سازی سازمان — فقط ابرادمین
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN')
    const { status } = await readJson<{ status?: string }>(req)
    if (!status || !['ACTIVE', 'SUSPENDED'].includes(status)) {
      throw new ApiError('وضعیت نامعتبر است', 400, 'BAD_STATUS')
    }
    const org = await db.organization.findUnique({ where: { id } })
    if (!org) throw new ApiError('سازمان یافت نشد', 404)

    const updated = await db.organization.update({ where: { id }, data: { status } })
    await logAudit({
      actorId: user.id,
      orgId: id,
      action: 'admin.org_status_change',
      entity: 'organization',
      entityId: id,
      before: { status: org.status },
      after: { status },
    })
    return jsonOk({ org: { id: updated.id, status: updated.status } })
  })
}
