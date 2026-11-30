import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { getOrgFeatures } from '@/lib/entitlements'
import { effectiveStatus } from '@/lib/subscription'

// اشتراک جاری + فهرست پلن‌ها (آخرین نسخه هر پلن)
export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const { features, subscription } = await getOrgFeatures(org.id)
    const status = subscription ? effectiveStatus(subscription) : null

    const plans = await db.plan.findMany({
      include: { versions: { orderBy: { effectiveFrom: 'desc' }, take: 1, include: { features: true } } },
      orderBy: { code: 'asc' },
    })

    return jsonOk({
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
      plans: plans.map((p) => ({
        versionId: p.versions[0]?.id ?? '',
        code: p.code,
        name: p.name,
        price: p.versions[0]?.price ?? 0,
        features: Object.fromEntries(p.versions[0]?.features.map((f) => [f.key, f.value]) ?? []),
      })),
    })
  })
}
