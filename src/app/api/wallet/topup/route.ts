import { randomBytes } from 'crypto'
import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { WALLET_TOPUP_CAP } from '@/lib/config'
import { parseAmount } from '@/lib/money'
import { logAudit } from '@/lib/audit'

const TOPUP_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT']

// شارژ کیف پول از درگاه (شبیه‌ساز در این اسکلت) — enforcement سقف ۵ میلیون تومان
export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...TOPUP_ROLES)
    const body = await readJson<{ amount?: number | string }>(req)
    const amount = parseAmount(String(body.amount ?? ''))
    if (!amount) throw new ApiError('مبلغ نامعتبر است', 400, 'BAD_AMOUNT')
    if (amount > WALLET_TOPUP_CAP) {
      throw new ApiError(
        `سقف پرداخت درگاه ${WALLET_TOPUP_CAP.toLocaleString('fa-IR')} تومان است. برای مبالغ بیشتر، «حواله بانکی» را ثبت کنید تا با فاکتور رسمی و تایید مالی تایید شود.`,
        422,
        'OVER_CAP',
      )
    }

    const gatewayRef = `PG-${randomBytes(4).toString('hex').toUpperCase()}`
    const txn = await db.txn.create({
      data: {
        orgId: org.id,
        kind: 'TOPUP_GATEWAY',
        status: 'PENDING',
        method: 'MOCK_GATEWAY',
        gatewayRef,
        amount: BigInt(amount),
        meta: JSON.stringify({ amount, startedBy: user.phone }),
      },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'wallet.topup_request',
      entity: 'txn',
      entityId: txn.id,
      after: { amount, gatewayRef },
    })

    return jsonOk({ ref: gatewayRef, amount })
  })
}
