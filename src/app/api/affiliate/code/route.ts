import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireUser } from '@/lib/auth'
import { ensureAffiliateProfile, generateAffiliateCode } from '@/lib/affiliate'
import { logAudit } from '@/lib/audit'

// ساخت یا چرخش کد معرف
// POST /api/affiliate/code  { rotate?: boolean }
// چرخش فقط تا زمانی مجاز است که هیچ ارجاع تبدیل‌شده (REWARDED) روی کد فعلی نباشد
export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const body = await req.json().catch(() => ({})) as { rotate?: boolean }

    const profile = await ensureAffiliateProfile(user.id)
    const current = await db.affiliateProfile.findUnique({ where: { id: profile.profileId } })
    if (!current) throw new ApiError('پروفایل معرف یافت نشد', 500)

    if (!body.rotate) {
      return jsonOk({ code: current.code, rotated: false })
    }

    const rewardedCount = await db.referral.count({
      where: { affiliateId: current.id, status: 'REWARDED' },
    })
    if (rewardedCount > 0) {
      throw new ApiError(
        'کد فعلی دارای ارجاع تبدیل‌شده است و قابل چرخش نیست؛ با پشتیبانی تماس بگیرید',
        409,
        'CODE_LOCKED',
      )
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateAffiliateCode()
      try {
        const updated = await db.affiliateProfile.update({ where: { id: current.id }, data: { code } })
        await logAudit({
          actorId: user.id,
          action: 'affiliate.code_rotated',
          entity: 'affiliate',
          entityId: current.id,
          before: { code: current.code },
          after: { code },
        })
        return jsonOk({ code: updated.code, rotated: true })
      } catch {
        // تصادم کد یکتا — تلاش مجدد
      }
    }
    throw new ApiError('تولید کد جدید ناموفق بود', 500)
  })
}
