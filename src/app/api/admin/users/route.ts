import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'

export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN')
    const users = await db.user.findMany({
      where: { status: { not: 'DELETED' } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { _count: { select: { memberships: true, sessions: true } } },
    })
    return jsonOk({ users })
  })
}
