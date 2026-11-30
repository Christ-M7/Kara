import { type NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser, clearAuthCookies } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

// ویرایش نام کاربر
export async function PATCH(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const { name } = await readJson<{ name?: string }>(req)
    const trimmed = name?.trim() ?? ''
    if (trimmed.length > 80) throw new ApiError('نام حداکثر ۸۰ نویسه است', 400, 'BAD_NAME')
    const updated = await db.user.update({ where: { id: user.id }, data: { name: trimmed || null } })
    await logAudit({ actorId: user.id, action: 'profile.update', entity: 'user', entityId: user.id, after: { name: updated.name } })
    return jsonOk({ ok: true, name: updated.name })
  })
}

// حذف حساب (حریم خصوصی) — مالک سازمان مجاز به حذف نیست
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const ownerMembership = await db.orgMember.findFirst({
      where: { userId: user.id, role: 'OWNER', status: 'ACTIVE' },
    })
    if (ownerMembership) {
      throw new ApiError('مالک سازمان نمی‌تواند حساب را حذف کند. ابتدا مالکیت را منتقل کنید.', 400, 'OWNER_CANNOT_DELETE')
    }
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data: { status: 'DELETED', name: null } }),
      db.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
      db.orgMember.updateMany({ where: { userId: user.id, status: 'ACTIVE' }, data: { status: 'REMOVED' } }),
    ])
    await logAudit({ actorId: user.id, action: 'profile.delete', entity: 'user', entityId: user.id })
    const res = NextResponse.json(
      { ok: true, data: { ok: true } },
      { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } },
    )
    clearAuthCookies(res)
    return res
  })
}
