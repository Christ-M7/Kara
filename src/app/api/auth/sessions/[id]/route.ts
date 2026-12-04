import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireUser } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

/*
  ابطال یک نشست مشخص کاربر (دلتا ۴.۰-۴) — فقط نشست خود کاربر؛ ابطال نشست جاری
  مجاز نیست (برای آن از خروج عادی استفاده می‌شود).
*/
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const user = await requireUser(req)
    if (id === user.sid) {
      throw new ApiError('نشست جاری را با «خروج از حساب» ببندید', 400, 'CURRENT_SESSION')
    }
    const session = await db.session.findUnique({ where: { id } })
    if (!session || session.userId !== user.id) throw new ApiError('نشست یافت نشد', 404)
    if (session.revokedAt) throw new ApiError('این نشست قبلاً ابطال شده است', 409, 'ALREADY_REVOKED')

    await db.session.update({ where: { id }, data: { revokedAt: new Date() } })
    await logAudit({
      actorId: user.id,
      action: 'session.revoke',
      entity: 'session',
      entityId: id,
      after: { userAgent: session.userAgent?.slice(0, 80) ?? null },
    })
    return jsonOk({ ok: true })
  })
}
