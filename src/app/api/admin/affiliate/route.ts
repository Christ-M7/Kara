import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'

// پنل ادمین: لیست کامل معرف‌ها، ارجاع‌ها و کمیسیون‌ها
// GET /api/admin/affiliate  (SUPERADMIN | FINANCE)
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE')

    const [profiles, pendingCount] = await Promise.all([
      db.affiliateProfile.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { phone: true, name: true, status: true } },
          referrals: {
            orderBy: { createdAt: 'desc' },
            include: {
              referredOrg: { select: { name: true } },
              referredUser: { select: { phone: true, name: true } },
              commissions: true,
            },
          },
        },
      }),
      db.commission.count({ where: { status: 'PENDING_REVIEW' } }),
    ])

    return jsonOk({
      pendingCommissions: pendingCount,
      affiliates: profiles.map((p) => {
        const commissions = p.referrals.flatMap((r) => r.commissions)
        const sumBy = (status: string) =>
          commissions.filter((c) => c.status === status).reduce((acc, c) => acc + Number(c.amount), 0)
        return {
          id: p.id,
          code: p.code,
          status: p.status,
          createdAt: p.createdAt.toISOString(),
          user: p.user,
          stats: {
            totalReferrals: p.referrals.length,
            rewarded: p.referrals.filter((r) => r.status === 'REWARDED').length,
            pendingAmount: sumBy('PENDING_REVIEW'),
            paidAmount: sumBy('PAID'),
          },
          referrals: p.referrals.map((r) => ({
            id: r.id,
            status: r.status,
            fraudNote: r.fraudNote,
            createdAt: r.createdAt.toISOString(),
            orgName: r.referredOrg?.name ?? null,
            referredUser: r.referredUser,
            commissions: r.commissions.map((c) => ({
              id: c.id,
              amount: Number(c.amount),
              rate: c.rate,
              status: c.status,
              createdAt: c.createdAt.toISOString(),
            })),
          })),
        }
      }),
    })
  })
}
