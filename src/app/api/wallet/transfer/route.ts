import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { parseAmount } from '@/lib/money'
import { logAudit, logEvent } from '@/lib/audit'

const TOPUP_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT']

// ثبت حواله بانکی برای مبالغ بالای سقف درگاه — نیازمند تایید مالی (dual control)
export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...TOPUP_ROLES)
    const body = await readJson<{ amount?: number | string; bankRef?: string; note?: string }>(req)
    const amount = parseAmount(String(body.amount ?? ''))
    if (!amount) throw new ApiError('مبلغ نامعتبر است', 400, 'BAD_AMOUNT')
    if (amount > 5e12) throw new ApiError('مبلغ خارج از محدوده مجاز است', 400, 'BAD_AMOUNT')

    const txn = await db.txn.create({
      data: {
        orgId: org.id,
        kind: 'TOPUP_TRANSFER',
        status: 'PENDING_APPROVAL',
        method: 'BANK_TRANSFER',
        amount: BigInt(amount),
        meta: JSON.stringify({ bankRef: body.bankRef?.trim() || null, note: body.note?.trim() || null, requestedBy: user.phone }),
      },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'wallet.transfer_request',
      entity: 'txn',
      entityId: txn.id,
      after: { amount, bankRef: body.bankRef ?? null },
    })
    await logEvent('transfer_requested', org.id, user.id, { amount })

    return jsonOk({ ok: true, txnId: txn.id, amount })
  })
}
