import { type NextRequest } from 'next/server'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { activatePlan, effectiveStatus } from '@/lib/subscription'
import { getActiveSubscription, featuresOf } from '@/lib/entitlements'

const UPGRADE_ROLES = ['OWNER', 'ADMIN']

// ارتقای پلن — کسر از کیف پول اتمیک است؛ در کمبود موجودی 402 با مبلغ لازم
export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...UPGRADE_ROLES)
    const { planVersionId } = await readJson<{ planVersionId?: string }>(req)
    if (!planVersionId) throw new ApiError('انتخاب پلن الزامی است', 400, 'NO_PLAN')

    const outcome = await activatePlan(org.id, planVersionId, user.id, 'UPGRADE')
    if (!outcome.ok) {
      throw new ApiError(
        `موجودی کیف پول کافی نیست. مبلغ لازم: ${outcome.needAmount.toLocaleString('fa-IR')} تومان، موجودی: ${outcome.balance.toLocaleString('fa-IR')} تومان. ابتدا کیف پول را شارژ کنید.`,
        402,
        'WALLET_INSUFFICIENT',
      )
    }

    const subscription = await getActiveSubscription(org.id)
    return jsonOk({
      ok: true,
      subscription: subscription
        ? {
            planCode: subscription.planVersion.plan.code,
            planName: subscription.planVersion.plan.name,
            price: subscription.planVersion.price,
            status: effectiveStatus(subscription),
            periodEnd: subscription.periodEnd.toISOString(),
            features: featuresOf(subscription),
          }
        : null,
    })
  })
}
