import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'
import { withLock } from '@/lib/lock'
import { logAudit } from '@/lib/audit'
import { notifyUser } from '@/lib/notify'

// تصمیم ادمین روی کمیسیون معرف
// POST /api/admin/affiliate/decide  { commissionId, decision: 'APPROVED'|'REJECTED'|'PAID', note? }
// اکشن‌ها داخل قفل commissionId سریال می‌شوند (بدون TOCTOU روی گذار وضعیت)
// PAID نهایی است و پس از آن تغییر وضعیت مجاز نیست (سیاست مالی append-only)
export async function POST(req: NextRequest) {
  return handle(async () => {
    const admin = await requireUser(req)
    requireSystemRole(admin, 'SUPERADMIN', 'FINANCE')

    const { commissionId, decision, note } = await readJson<{
      commissionId?: string
      decision?: 'APPROVED' | 'REJECTED' | 'PAID'
      note?: string
    }>(req)

    if (!commissionId || !decision) throw new ApiError('پارامترهای تصمیم ناقص است', 400, 'BAD_INPUT')
    if (!['APPROVED', 'REJECTED', 'PAID'].includes(decision)) {
      throw new ApiError('تصمیم نامعتبر است', 400, 'BAD_DECISION')
    }
    // گذارهای مجاز وضعیت
    const allowed: Record<string, string[]> = {
      APPROVED: ['PENDING_REVIEW'],
      REJECTED: ['PENDING_REVIEW', 'APPROVED'],
      PAID: ['APPROVED'],
    }

    const result = await withLock(`commission:${commissionId}`, async () => {
      const commission = await db.commission.findUnique({
        where: { id: commissionId },
        include: {
          referral: { include: { affiliate: { include: { user: true } }, referredOrg: true } },
        },
      })
      if (!commission) throw new ApiError('کمیسیون یافت نشد', 404, 'NOT_FOUND')
      if (!allowed[decision].includes(commission.status)) {
        throw new ApiError(
          `گذار وضعیت از «${commission.status}» به «${decision}» مجاز نیست`,
          409,
          'INVALID_TRANSITION',
        )
      }

      await db.commission.update({
        where: { id: commissionId },
        data: {
          status: decision,
          decisionNote: note?.trim() || null,
          decidedById: admin.id,
          decidedAt: new Date(),
        },
      })
      return commission
    })

    await logAudit({
      actorId: admin.id,
      orgId: result.referral.referredOrgId,
      action: `affiliate.commission_${decision.toLowerCase()}`,
      entity: 'commission',
      entityId: commissionId,
      before: { status: result.status },
      after: { status: decision, note: note ?? null },
    })

    // اعلان به مالک کد معرف
    if (decision === 'PAID') {
      await notifyUser(
        result.referral.affiliate.userId,
        'COMMISSION_APPROVED',
        'پورسانت شما پرداخت شد',
        `مبلغ ${Number(result.amount).toLocaleString('fa-IR')} تومان پورسانت معرفی پرداخت شد.`,
      )
    }

    return jsonOk({ ok: true, status: decision })
  })
}
