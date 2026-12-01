import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser } from '@/lib/auth'
import { ensureAffiliateProfile, AFFILIATE_RATE_PCT } from '@/lib/affiliate'
import { AFFILIATE_COMMISSION_PCT } from '@/lib/config'

// پروفایل معرف کاربر جاری + آمار کامل
// GET /api/affiliate/me
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const profile = await ensureAffiliateProfile(user.id)

    const referrals = await db.referral.findMany({
      where: { affiliateId: profile.profileId },
      orderBy: { createdAt: 'desc' },
      include: {
        commissions: true,
        referredOrg: { select: { name: true } },
      },
    })

    const allCommissions = referrals.flatMap((r) => r.commissions)
    const sumBy = (status: string) =>
      allCommissions.filter((c) => c.status === status).reduce((acc, c) => acc + Number(c.amount), 0)

    return jsonOk({
      code: profile.code,
      status: profile.status,
      ratePct: AFFILIATE_COMMISSION_PCT,
      stats: {
        totalReferrals: referrals.length,
        rewarded: referrals.filter((r) => r.status === 'REWARDED').length,
        pendingCommissions: allCommissions.filter((c) => c.status === 'PENDING_REVIEW').length,
        approvedAmount: sumBy('APPROVED'),
        paidAmount: sumBy('PAID'),
      },
      referrals: referrals.map((r) => ({
        id: r.id,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        orgName: r.referredOrg?.name ?? null,
        commissions: r.commissions.map((c) => ({
          id: c.id,
          amount: Number(c.amount),
          rate: c.rate,
          status: c.status,
          createdAt: c.createdAt.toISOString(),
        })),
      })),
    })
  })
}
