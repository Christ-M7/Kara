import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireUser } from '@/lib/auth'

// اعلان‌های کاربر جاری — شخصی (userId) + سازمانی (orgId و userId خالی)
// GET /api/notifications?limit=20
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)

    const membership = await db.orgMember.findFirst({
      where: { userId: user.id, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
    })

    const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') ?? '20') || 20, 50)

    const items = await db.notification.findMany({
      where: {
        OR: [
          { userId: user.id },
          ...(membership ? [{ orgId: membership.orgId, userId: null }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    })

    const unread = await db.notification.count({
      where: {
        readAt: null,
        OR: [
          { userId: user.id },
          ...(membership ? [{ orgId: membership.orgId, userId: null }] : []),
        ],
      },
    })

    return jsonOk({
      unread,
      items: items.map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        readAt: n.readAt?.toISOString() ?? null,
        createdAt: n.createdAt.toISOString(),
      })),
    })
  })
}
