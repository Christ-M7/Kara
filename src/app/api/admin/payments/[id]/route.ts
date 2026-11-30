import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'
import { creditWallet } from '@/lib/wallet'
import { withLock } from '@/lib/lock'
import { logAudit } from '@/lib/audit'

// تایید/رد حواله بانکی — نقش مالی یا ابرادمین
// (در نسخه عملیاتی: تایید دومرحله‌ای با دو کاربر متفاوت)
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE')
    const { action } = await readJson<{ action?: string }>(req)
    if (action !== 'approve' && action !== 'reject') {
      throw new ApiError('اقدام نامعتبر است', 400, 'BAD_ACTION')
    }

    const txn = await db.txn.findUnique({ where: { id } })
    if (!txn) throw new ApiError('تراکنش یافت نشد', 404)
    if (txn.kind !== 'TOPUP_TRANSFER') {
      throw new ApiError('فقط حواله بانکی نیازمند تایید است', 400, 'NOT_TRANSFER')
    }

    const amount = Number(txn.amount)
    let balance = 0
    if (action === 'approve') {
      // کل «بازخوانی وضعیت + نهایی‌سازی + اعتبارگذاری» داخل قفل سازمان انجام می‌شود تا
      // دو تایید هم‌زمان هرگز دوبار شارژ ایجاد نکنند (بدون TOCTOU).
      balance = await withLock(`wallet:${txn.orgId}`, async () => {
        const current = await db.txn.findUnique({ where: { id: txn.id } })
        if (!current || current.status !== 'PENDING_APPROVAL') {
          throw new ApiError('این تراکنش قبلاً بررسی شده است', 409, 'ALREADY_REVIEWED')
        }
        await db.$transaction(
          async (tx) => {
            await tx.txn.update({ where: { id: txn.id }, data: { status: 'SUCCESS' } })
            await creditWallet(tx, txn.orgId, txn.id, amount, 'bank_clearing')
          },
          { maxWait: 20_000, timeout: 20_000 },
        )
        const wallet = await db.wallet.findUnique({ where: { orgId: txn.orgId } })
        return Number(wallet?.balance ?? 0)
      })
    } else {
      await db.txn.update({
        where: { id: txn.id },
        data: { status: 'FAILED', meta: JSON.stringify({ rejectedBy: user.phone }) },
      })
    }

    await logAudit({
      actorId: user.id,
      orgId: txn.orgId,
      action: action === 'approve' ? 'admin.transfer_approve' : 'admin.transfer_reject',
      entity: 'txn',
      entityId: txn.id,
      before: { status: 'PENDING_APPROVAL' },
      after: { status: action === 'approve' ? 'SUCCESS' : 'FAILED', amount, balance },
    })

    return jsonOk({ ok: true, status: action === 'approve' ? 'SUCCESS' : 'FAILED', amount, balance })
  })
}
