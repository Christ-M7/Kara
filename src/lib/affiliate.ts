import { randomBytes } from 'crypto'
import { db } from '@/lib/db'
import { ApiError } from './api'
import { logAudit } from './audit'

// ============================================================
// ماژول همکاری در فروش (Affiliate) — موتور ضدتقلب (دلتا ۲.۱)
// قواعد ضدتقلب:
//  ۱) هر کاربر حداکثر یک کد معرف (unique در سطح دیتابیس)
//  ۲) خودارجاع ممنوع — مالک کد نمی‌تواند خودش را معرفی کند
//  ۳) هر کاربر تازه‌وارد فقط یک‌بار قابل انتساب (unique referredUserId)
//  ۴) پورسانت فقط روی «اولین» شارژ موفق اشتراک پولی (price > 0) — پلن رایگان پورسانت ندارد
//  ۵) کد معرف باید در وضعیت ACTIVE باشد (ادمین می‌تواند تعلیق کند)
//  ۶) همه تصمیم‌های ادمین در لاگ ممیز append-only ثبت می‌شود
// ============================================================

export const AFFILIATE_RATE_PCT = 20 // درصد پورسانت از اولین شارژ اشتراک پولی

// کد عمومی معرف: ۸ نویسه از الفبای بدون ابهام (بدون 0/O و 1/I)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function generateAffiliateCode(): string {
  const bytes = randomBytes(8)
  let code = ''
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  return code
}

// ساخت پروفایل معرف — idempotent
export async function ensureAffiliateProfile(userId: string): Promise<{ profileId: string; code: string }> {
  const existing = await db.affiliateProfile.findUnique({ where: { userId } })
  if (existing) return { profileId: existing.id, code: existing.code }
  // تولید کد یکتا با تلاش مجدد در برابر تصادم
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const created = await db.affiliateProfile.create({
        data: { userId, code: generateAffiliateCode() },
      })
      return { profileId: created.id, code: created.code }
    } catch {
      // تصادم کد یکتا یا رقابت unique userId — تلاش مجدد
    }
  }
  const fallback = await db.affiliateProfile.findUnique({ where: { userId } })
  if (!fallback) throw new ApiError('ایجاد کد معرف ناموفق بود', 500)
  return { profileId: fallback.id, code: fallback.code }
}

// انتساب ارجاع هنگام ساخت سازمان — با اعتبارسنجی ضدتقلب
// خطای ارجاع هرگز نباید جلوی ثبت‌نام را بگیرد: خروجی همیشه { attributed, reason? }
export async function attributeReferral(params: {
  refCode: string
  newUserId: string
  newUserName: string
  orgId: string
}): Promise<{ attributed: boolean; reason?: string }> {
  const { refCode, newUserId, newUserName, orgId } = params

  const affiliate = await db.affiliateProfile.findUnique({ where: { code: refCode.trim().toUpperCase() } })
  if (!affiliate || affiliate.status !== 'ACTIVE') {
    return { attributed: false, reason: 'کد معرف نامعتبر یا غیرفعال است' }
  }

  // قاعده ۲: خودارجاع ممنوع
  if (affiliate.userId === newUserId) {
    return { attributed: false, reason: 'خودارجاع مجاز نیست' }
  }

  // قاعده ۳: هر کاربر فقط یک‌بار قابل انتساب
  const existingReferral = await db.referral.findUnique({ where: { referredUserId: newUserId } })
  if (existingReferral) {
    return { attributed: false, reason: 'این کاربر قبلاً به معرف دیگری منتسب شده است' }
  }

  await db.referral.create({
    data: {
      affiliateId: affiliate.id,
      referredUserId: newUserId,
      referredOrgId: orgId,
      status: 'ATTRIBUTED',
    },
  })

  await logAudit({
    actorId: newUserId,
    orgId,
    action: 'affiliate.referral_attributed',
    entity: 'referral',
    entityId: affiliate.id,
    after: { code: refCode, affiliateUserId: affiliate.userId, referredUser: newUserName },
  })

  return { attributed: true }
}

// قلاب کمیسیون: پس از موفقیت شارژ اشتراک پولی فراخوانی می‌شود
// فقط اولین شارژِ پولیِ سازمان منتسب‌شده پورسانت می‌گیرد (قاعده ۴)
export async function recordCommissionIfEligible(params: {
  orgId: string
  txnId: string
  paidAmount: number
}): Promise<{ recorded: boolean }> {
  const { orgId, txnId, paidAmount } = params
  if (paidAmount <= 0) return { recorded: false }

  const referral = await db.referral.findFirst({
    where: { referredOrgId: orgId },
    orderBy: { createdAt: 'asc' },
  })
  if (!referral) return { recorded: false }

  const affiliate = await db.affiliateProfile.findUnique({ where: { id: referral.affiliateId } })
  if (!affiliate || affiliate.status !== 'ACTIVE') return { recorded: false }

  // فقط اولین کمیسیونِ هر ارجاع
  const alreadyCommissioned = await db.commission.findFirst({ where: { referralId: referral.id } })
  if (alreadyCommissioned) return { recorded: false }

  const amount = Math.round((paidAmount * AFFILIATE_RATE_PCT) / 100)
  if (amount <= 0) return { recorded: false }

  await db.commission.create({
    data: {
      referralId: referral.id,
      txnId,
      amount: BigInt(amount),
      rate: AFFILIATE_RATE_PCT,
      status: 'PENDING_REVIEW',
    },
  })

  await db.referral.update({ where: { id: referral.id }, data: { status: 'REWARDED' } })

  await logAudit({
    orgId,
    action: 'affiliate.commission_recorded',
    entity: 'commission',
    entityId: referral.id,
    after: { amount, rate: AFFILIATE_RATE_PCT, status: 'PENDING_REVIEW' },
  })

  return { recorded: true }
}
