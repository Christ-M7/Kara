import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'

// لاگ ممیز — فقط خواندنی برای تمام نقش‌های ادمین
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE', 'SUPPORT', 'CONTENT', 'AUDITOR')
    const q = req.nextUrl.searchParams.get('q')?.trim()
    const before = req.nextUrl.searchParams.get('before')

    const logs = await db.auditLog.findMany({
      where: {
        ...(q ? { action: { contains: q } } : {}),
        ...(before ? { createdAt: { lt: new Date(before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        actor: { select: { phone: true, name: true, systemRole: true } },
        org: { select: { name: true } },
      },
    })
    return jsonOk({ logs })
  })
}
