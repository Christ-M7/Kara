import { db } from '@/lib/db'
import { ApiError } from './api'
import { debitWallet } from './wallet'
import { withLock } from './lock'
import { logAudit, logEvent } from './audit'
import { recordCommissionIfEligible } from './affiliate'
import { notifyOrgMembers } from './notify'
import { GRACE_DAYS, PERIOD_DAYS } from './config'

export type EffectiveStatus = 'ACTIVE' | 'GRACE' | 'SUSPENDED'

// وضعیت مؤثر اشتراک — حتی پیش از اجرای dunning محاسبه می‌شود
export function effectiveStatus(sub: { status: string; periodEnd: Date; graceEnd: Date | null }): EffectiveStatus {
  const now = new Date()
  if (sub.status === 'SUSPENDED' || sub.status === 'CANCELED') return 'SUSPENDED'
  if (sub.periodEnd.getTime() >= now.getTime()) return 'ACTIVE'
  if (sub.graceEnd && sub.graceEnd.getTime() >= now.getTime()) return 'GRACE'
  return 'SUSPENDED'
}

export function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000)
}

// فعال‌سازی پلن: قیمت > ۰ از کیف پول کسر می‌شود (اتمیک)
// خروجی ناموفق فقط در صورت کمبود موجودی است — سیاست dunning: مهلت ۷ روزه
export async function activatePlan(
  orgId: string,
  planVersionId: string,
  actorId: string | null,
  via: 'UPGRADE' | 'AUTO_RENEW',
): Promise<{ ok: true } | { ok: false; needAmount: number; balance: number }> {
  const version = await db.planVersion.findUnique({ where: { id: planVersionId }, include: { plan: true } })
  if (!version) throw new ApiError('نسخه پلن یافت نشد', 404)
  const price = Number(version.price)

  if (price > 0) {
    const wallet = await db.wallet.findUnique({ where: { orgId } })
    const balance = Number(wallet?.balance ?? BigInt(0))
    if (balance < price) return { ok: false, needAmount: price, balance }
  }

  const periodEnd = addDays(new Date(), PERIOD_DAYS)

  try {
    // کسر از کیف پول باید به‌ازای هر سازمان سریال باشد (اتمیک بودن مانده)
    await withLock(`wallet:${orgId}`, () =>
      db.$transaction(
        async (tx) => {
          if (price > 0) {
            const txn = await tx.txn.create({
              data: {
                orgId,
                kind: 'CHARGE_SUBSCRIPTION',
                status: 'SUCCESS',
                amount: BigInt(price),
                meta: JSON.stringify({ planCode: version.plan.code, via, planVersionId }),
              },
            })
            await debitWallet(tx, orgId, txn.id, price, 'subscription_revenue')
          }
          await tx.subscription.updateMany({
            where: { orgId, status: { in: ['ACTIVE', 'GRACE'] } },
            data: { status: 'CANCELED' },
          })
          await tx.subscription.create({
            data: { orgId, planVersionId, status: 'ACTIVE', periodStart: new Date(), periodEnd },
          })
        },
        { maxWait: 20_000, timeout: 20_000 },
      ),
    )
  } catch (error) {
    // رقابت هم‌زمانی: اگر کسر درون تراکنش با کمبود موجودی شکست خورد،
    // به‌جای خطای خام ۴۰۲ خام، خروجی استاندارد کمبود موجودی برگردانده می‌شود.
    if (error instanceof ApiError && error.code === 'WALLET_INSUFFICIENT') {
      const wallet = await db.wallet.findUnique({ where: { orgId } })
      return { ok: false as const, needAmount: price, balance: Number(wallet?.balance ?? BigInt(0)) }
    }
    throw error
  }

  // قلاب کمیسیون معرف: فقط اولین شارژ پولی سازمان منتسب‌شده پورسانت می‌گیرد
  if (price > 0) {
    try {
      const lastTxn = await db.txn.findFirst({
        where: { orgId, kind: 'CHARGE_SUBSCRIPTION', status: 'SUCCESS' },
        orderBy: { createdAt: 'desc' },
      })
      if (lastTxn) {
        await recordCommissionIfEligible({ orgId, txnId: lastTxn.id, paidAmount: price })
      }
    } catch (error) {
      // خطای ماژول معرف هرگز نباید فعال‌سازی اشتراک را متوقف کند
      console.error('[affiliate] ثبت کمیسیون ناموفق بود', error)
    }
  }

  await notifyOrgMembers(orgId, 'SUB_RENEWED', 'اشتراک فعال شد', `پلن «${version.plan.name}» برای یک دوره ۳۰ روزه فعال شد.`)

  await logAudit({
    actorId,
    orgId,
    action: via === 'UPGRADE' ? 'subscription.upgrade' : 'subscription.auto_renew',
    entity: 'subscription',
    entityId: planVersionId,
    after: { planCode: version.plan.code, price, periodEnd: periodEnd.toISOString() },
  })
  await logEvent(via === 'UPGRADE' ? 'subscription_upgraded' : 'subscription_renewed', orgId, actorId, {
    planCode: version.plan.code,
    price,
  })

  return { ok: true }
}

// اجرای چک دوره‌ای Dunning — از پنل ادمین یا cron فراخوانی می‌شود
// ACTIVE منقضی → تلاش تمدید خودکار از کیف پول → شکست: GRACE ۷ روزه → SUSPENDED
export async function runDunning(actorId: string | null) {
  const now = new Date()
  const result = { renewed: 0, graced: 0, suspended: 0 }

  const activeSubs = await db.subscription.findMany({
    where: { status: 'ACTIVE', periodEnd: { lt: now } },
    include: { planVersion: { include: { plan: true } } },
  })
  for (const sub of activeSubs) {
    const outcome = await activatePlan(sub.orgId, sub.planVersionId, actorId, 'AUTO_RENEW')
    if (outcome.ok) {
      result.renewed += 1
      continue
    }
    const graceEnd = addDays(sub.periodEnd, GRACE_DAYS)
    await db.subscription.update({
      where: { id: sub.id },
      data: { status: 'GRACE', graceEnd },
    })
    await notifyOrgMembers(
      sub.orgId,
      'SUB_GRACE',
      'مهلت ۷ روزه تمدید فعال شد',
      `پرداخت خودکار پلن «${sub.planVersion.plan.name}» ناموفق بود؛ تا ${graceEnd.toLocaleDateString('fa-IR')} برای شارژ کیف پول و تمدید فرصت دارید.`,
    )
    await logEvent('subscription_grace', sub.orgId, null, { planCode: sub.planVersion.plan.code })
    await logAudit({
      orgId: sub.orgId,
      action: 'dunning.grace',
      entity: 'subscription',
      entityId: sub.id,
      after: { graceEnd: graceEnd.toISOString() },
    })
    result.graced += 1
  }

  const graceSubs = await db.subscription.findMany({
    where: { status: 'GRACE', graceEnd: { lt: now } },
  })
  for (const sub of graceSubs) {
    await db.subscription.update({ where: { id: sub.id }, data: { status: 'SUSPENDED' } })
    await notifyOrgMembers(
      sub.orgId,
      'SUB_SUSPENDED',
      'اشتراک سازمان تعلیق شد',
      'دوره مهلت بدون تمدید به پایان رسید؛ دسترسی به ماژول‌ها محدود شد. برای فعال‌سازی مجدد، کیف پول را شارژ کنید.',
    )
    await logEvent('subscription_suspended', sub.orgId, null, {})
    await logAudit({ orgId: sub.orgId, action: 'dunning.suspend', entity: 'subscription', entityId: sub.id })
    result.suspended += 1
  }

  await logAudit({
    actorId,
    action: 'dunning.run',
    entity: 'system',
    after: result,
  })

  return result
}
