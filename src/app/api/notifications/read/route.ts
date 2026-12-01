import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser } from '@/lib/auth'

// علامت‌گذاری اعلان‌ها به‌عنوان خوانده‌شده
// POST /api/notifications/read  { id?: string } — بدون id: همه اعلان‌های کاربر
export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const { id } = await readJson<{ id?: string }>(req).catch(() => ({ id: undefined }) as { id?: string })

    const membership = await db.orgMember.findFirst({
      where: { userId: user.id, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
    })

    const scope = {
      OR: [
        { userId: user.id },
        ...(membership ? [{ orgId: membership.orgId, userId: null }] : []),
      ],
    }

    if (id) {
      const target = await db.notification.findUnique({ where: { id } })
      if (!target) throw new ApiError('اعلان یافت نشد', 404, 'NOT_FOUND')
      const allowed =
        target.userId === user.id ||
        (membership && target.orgId === membership.orgId && target.userId === null)
      if (!allowed) throw new ApiError('دسترسی غیرمجاز است', 403, 'FORBIDDEN')
      await db.notification.update({ where: { id }, data: { readAt: new Date() } })
      return jsonOk({ ok: true })
    }

    await db.notification.updateMany({ where: { ...scope, readAt: null }, data: { readAt: new Date() } })
    return jsonOk({ ok: true })
  })
}
