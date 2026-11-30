import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser } from '@/lib/auth'
import { getActiveSubscription, featuresOf } from '@/lib/entitlements'
import { effectiveStatus } from '@/lib/subscription'
import { getActiveTaxRate } from '@/lib/tax'

// پروفایل نشست: کاربر + سازمان فعال + اشتراک + نرخ مالیات جاری
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const taxRate = await getActiveTaxRate()

    const member = await db.orgMember.findFirst({
      where: { userId: user.id, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      include: { org: true },
    })

    if (!member) {
      return jsonOk({
        user: { id: user.id, phone: user.phone, name: user.name, systemRole: user.systemRole },
        needsOrg: true,
        org: null,
        taxRate,
      })
    }

    const [wallet, subscription] = await Promise.all([
      db.wallet.findUnique({ where: { orgId: member.orgId } }),
      getActiveSubscription(member.orgId),
    ])
    const status = subscription ? effectiveStatus(subscription) : 'SUSPENDED'
    const features = featuresOf(subscription)

    return jsonOk({
      user: { id: user.id, phone: user.phone, name: user.name, systemRole: user.systemRole },
      needsOrg: false,
      org: {
        id: member.orgId,
        name: member.org.name,
        role: member.role,
        status: member.org.status,
        walletBalance: wallet?.balance ?? 0,
        subscription: subscription
          ? {
              id: subscription.id,
              planCode: subscription.planVersion.plan.code,
              planName: subscription.planVersion.plan.name,
              price: subscription.planVersion.price,
              status,
              rawStatus: subscription.status,
              periodEnd: subscription.periodEnd.toISOString(),
              graceEnd: subscription.graceEnd?.toISOString() ?? null,
              features,
            }
          : null,
      },
      taxRate,
    })
  })
}
