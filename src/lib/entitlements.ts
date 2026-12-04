import { db } from '@/lib/db'
import { ApiError } from './api'

// سرویس Entitlements — ماتریس دسترسی پلن در دیتابیس، نه در کد (دلتا ۲.۱-۳)

export type OrgFeatures = {
  maxUsers: number | null
  maxInvoicesPerMonth: number | null
  maxCatalogItems: number | null
  moadian: 'none' | 'included'
}

export type ActiveSubscription = Awaited<ReturnType<typeof getActiveSubscription>>

export async function getActiveSubscription(orgId: string) {
  return db.subscription.findFirst({
    where: { orgId, status: { in: ['ACTIVE', 'GRACE'] } },
    orderBy: { createdAt: 'desc' },
    include: { planVersion: { include: { plan: true, features: true } } },
  })
}

export function featuresOf(sub: ActiveSubscription | null): OrgFeatures {
  const map = new Map<string, string>()
  sub?.planVersion.features.forEach((f) => map.set(f.key, f.value))
  const parse = (key: string): number | null => {
    const raw = map.get(key)
    if (raw === undefined) return null
    const n = Number(raw)
    return n === -1 ? null : n
  }
  return {
    maxUsers: parse('maxUsers'),
    maxInvoicesPerMonth: parse('maxInvoicesPerMonth'),
    maxCatalogItems: parse('maxCatalogItems'),
    moadian: (map.get('moadian') as OrgFeatures['moadian']) ?? 'none',
  }
}

export async function getOrgFeatures(orgId: string) {
  const subscription = await getActiveSubscription(orgId)
  return { features: featuresOf(subscription), subscription }
}

function startOfMonth(): Date {
  const now = new Date()
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1))
}

// سقف فاکتور پلن رایگان: ۲۰ فاکتور در ماه — پیشفاکتور (QUOTE) از شمارش مستثناست (دلتا ۴.۰-۱)
export async function assertCanCreateInvoice(orgId: string): Promise<OrgFeatures> {
  const { features, subscription } = await getOrgFeatures(orgId)
  if (!subscription) throw new ApiError('اشتراک فعالی برای سازمان یافت نشد', 403, 'NO_SUBSCRIPTION')
  if (features.maxInvoicesPerMonth !== null) {
    const count = await db.invoice.count({ where: { orgId, createdAt: { gte: startOfMonth() }, status: { not: 'QUOTE' } } })
    if (count >= features.maxInvoicesPerMonth) {
      throw new ApiError(
        `سقف پلن (${features.maxInvoicesPerMonth} فاکتور در ماه) تکمیل شده است. برای صدور نامحدود، پلن را ارتقا دهید.`,
        403,
        'QUOTA_EXCEEDED',
      )
    }
  }
  return features
}

export async function assertCanInvite(orgId: string) {
  const { features } = await getOrgFeatures(orgId)
  if (features.maxUsers !== null) {
    const count = await db.orgMember.count({ where: { orgId, status: 'ACTIVE' } })
    if (count >= features.maxUsers) {
      throw new ApiError(
        `سقف کاربران پلن (${features.maxUsers} کاربر) تکمیل شده است. برای افزودن همکار، پلن را ارتقا دهید.`,
        403,
        'QUOTA_EXCEEDED',
      )
    }
  }
}

// مؤدیان به‌عنوان اهرم ارتقا: رایگان ندارد، پایه با کارمزد، حرفه‌ای رایگان
export async function assertMoadianAllowed(orgId: string) {
  const { features } = await getOrgFeatures(orgId)
  if (features.moadian !== 'included') {
    throw new ApiError('ارسال به سامانه مؤدیان در پلن رایگان فعال نیست. پلن را ارتقا دهید.', 403, 'PLAN_LIMIT')
  }
}

// سقف کاتالوگ خدمات — دلتا ۴.۰-۲
export async function assertCanAddCatalogItem(orgId: string): Promise<OrgFeatures> {
  const { features } = await getOrgFeatures(orgId)
  if (features.maxCatalogItems !== null) {
    const count = await db.catalogItem.count({ where: { orgId } })
    if (count >= features.maxCatalogItems) {
      throw new ApiError(
        `سقف کاتالوگ پلن (${features.maxCatalogItems} قلم) تکمیل شده است. برای کاتالوگ بزرگ‌تر، پلن را ارتقا دهید.`,
        403,
        'QUOTA_EXCEEDED',
      )
    }
  }
  return features
}
