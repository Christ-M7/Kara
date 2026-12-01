import { randomBytes } from 'crypto'
import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonErr, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { WALLET_TOPUP_CAP } from '@/lib/config'
import { initiateWithFailover } from '@/lib/adapters/gateway'
import { parseAmount } from '@/lib/money'
import { logAudit } from '@/lib/audit'

const TOPUP_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT']

// شارژ کیف پول از درگاه با زنجیره failover (دلتا ۲.۱)
// ترتیب درگاه‌ها از PAYMENT_GATEWAYS؛ اولین درگاه موفق نهایی می‌شود؛
// تمام تلاش‌ها در meta تراکنش ثبت می‌شود (قابل ممیزی)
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

    // زنجیره failover: به‌پرداخت → زرین‌پال → آیدی‌پی (اولین موفق)
    const gateway = await initiateWithFailover(amount, gatewayRef)
    if (!gateway.ok || !gateway.gateway) {
      // همه درگاه‌ها شکست خوردند — تراکنش با وضعیت FAILED ثبت می‌شود تا ممیزی کامل باشد
      await db.txn.create({
        data: {
          orgId: org.id,
          kind: 'TOPUP_GATEWAY',
          status: 'FAILED',
          method: 'GATEWAY_CHAIN',
          gatewayRef,
          amount: BigInt(amount),
          meta: JSON.stringify({ amount, startedBy: user.phone, attempts: gateway.attempts }),
        },
      })
      await logAudit({
        actorId: user.id,
        orgId: org.id,
        action: 'wallet.topup_failed',
        entity: 'txn',
        entityId: gatewayRef,
        after: { attempts: gateway.attempts },
      })
      return jsonErr('تمام درگاه‌های پرداخت پاسخ ندادند؛ بعداً تلاش کنید یا حواله بانکی ثبت کنید', 502, 'GATEWAY_DOWN')
    }

    const txn = await db.txn.create({
      data: {
        orgId: org.id,
        kind: 'TOPUP_GATEWAY',
        status: 'PENDING',
        method: gateway.gateway,
        gatewayRef,
        amount: BigInt(amount),
        meta: JSON.stringify({ amount, startedBy: user.phone, attempts: gateway.attempts }),
      },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'wallet.topup_request',
      entity: 'txn',
      entityId: txn.id,
      after: { amount, gatewayRef, gateway: gateway.gateway, attempts: gateway.attempts },
    })

    return jsonOk({ ref: gatewayRef, amount, gateway: gateway.gateway, gatewayLabel: gateway.gatewayLabel })
  })
}
