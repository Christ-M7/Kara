import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { creditWallet } from '@/lib/wallet'
import { withLock } from '@/lib/lock'
import { logAudit, logEvent } from '@/lib/audit'

const TOPUP_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT']

// تایید پرداخت درگاه (در اسکلت: شبیه‌ساز) — اعتبار فقط برای تراکنش در انتظار همان سازمان
export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...TOPUP_ROLES)
    const { ref } = await readJson<{ ref?: string }>(req)
    if (!ref) throw new ApiError('شناسه پرداخت لازم است', 400, 'BAD_REF')

    // کل عملیات «یافتن + نهایی‌کردن + اعتبارگذاری» داخل قفل سازمان انجام می‌شود تا
    // دو درخواست هم‌زمان با یک ref هرگز دوبار شارژ ایجاد نکنند (بدون TOCTOU).
    const { amount, balance } = await withLock(`wallet:${org.id}`, async () => {
      const pending = await db.txn.findFirst({
        where: { orgId: org.id, gatewayRef: ref, kind: 'TOPUP_GATEWAY', status: 'PENDING' },
      })
      if (!pending) throw new ApiError('تراکنش پرداخت یافت نشد یا قبلاً نهایی شده است', 404, 'TXN_NOT_FOUND')

      const amount = Number(pending.amount)
      await db.$transaction(
        async (tx) => {
          await tx.txn.update({ where: { id: pending.id }, data: { status: 'SUCCESS' } })
          await creditWallet(tx, org.id, pending.id, amount, 'gateway_clearing')
        },
        { maxWait: 20_000, timeout: 20_000 },
      )
      const wallet = await db.wallet.findUnique({ where: { orgId: org.id } })
      return { amount, balance: Number(wallet?.balance ?? 0) }
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'wallet.topup_confirm',
      entity: 'txn',
      entityId: ref,
      before: { status: 'PENDING' },
      after: { status: 'SUCCESS', amount, balance },
    })
    await logEvent('wallet_topup', org.id, user.id, { amount, ref })

    return jsonOk({ ok: true, balance })
  })
}
