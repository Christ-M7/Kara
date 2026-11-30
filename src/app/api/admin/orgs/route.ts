import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'

export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE', 'SUPPORT', 'AUDITOR')
    const q = req.nextUrl.searchParams.get('q')?.trim()

    const orgs = await db.organization.findMany({
      where: q ? { name: { contains: q } } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        members: { where: { role: 'OWNER' }, take: 1, include: { user: { select: { phone: true, name: true } } } },
        wallet: { select: { balance: true } },
        subscriptions: {
          // GRACE هم نمایش داده می‌شود تا وضعیت دقّی از تعلیق متمایز باشد
          where: { status: { in: ['ACTIVE', 'GRACE'] } },
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: { planVersion: { include: { plan: { select: { name: true, code: true } } } } },
        },
        _count: { select: { members: true, invoices: true } },
      },
    })
    // شمار اعضای فعال به‌ازای هر سازمان (_count.members حذف‌شده‌ها را هم می‌شمارد)
    const activeMembers = await db.orgMember.groupBy({
      by: ['orgId'],
      where: { orgId: { in: orgs.map((o) => o.id) }, status: 'ACTIVE' },
      _count: { _all: true },
    })
    const activeByOrg = new Map(activeMembers.map((m) => [m.orgId, m._count._all]))

    return jsonOk({
      orgs: orgs.map((o) => ({ ...o, memberCount: activeByOrg.get(o.id) ?? 0 })),
    })
  })
}
