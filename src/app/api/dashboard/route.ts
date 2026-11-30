import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'

// آمار داشبورد سازمان + ماده خام چک‌لیست فعال‌سازی
export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)

    const now = new Date()
    const monthStart = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1))

    const [customersCount, invoicesThisMonth, invoicesTotal, moadianSent, membersCount, wallet, hasTopupEver] =
      await Promise.all([
        db.customer.count({ where: { orgId: org.id, deletedAt: null } }),
        db.invoice.count({ where: { orgId: org.id, createdAt: { gte: monthStart } } }),
        db.invoice.count({ where: { orgId: org.id } }),
        db.invoice.count({ where: { orgId: org.id, status: 'SENT' } }),
        db.orgMember.count({ where: { orgId: org.id, status: 'ACTIVE' } }),
        db.wallet.findUnique({ where: { orgId: org.id } }),
        db.txn.count({
          where: { orgId: org.id, status: 'SUCCESS', kind: { in: ['TOPUP_GATEWAY', 'TOPUP_TRANSFER'] } },
        }),
      ])

    return jsonOk({
      customersCount,
      invoicesThisMonth,
      invoicesTotal,
      moadianSent,
      membersCount,
      walletBalance: wallet?.balance ?? 0,
      hasTopupEver: hasTopupEver > 0,
    })
  })
}
