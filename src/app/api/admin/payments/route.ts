import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'

// مدیریت تراکنش‌ها — فیلتر بر وضعیت و نوع
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE')
    const status = req.nextUrl.searchParams.get('status')

    const txns = await db.txn.findMany({
      where: status && ['PENDING', 'PENDING_APPROVAL', 'SUCCESS', 'FAILED'].includes(status) ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { org: { select: { name: true } } },
    })
    return jsonOk({ txns })
  })
}
