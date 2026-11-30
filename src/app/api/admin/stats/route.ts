import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'

// داشبورد ادمین — شاخص‌های کلیدی برای نقش‌های سیستمی مختلف
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE', 'SUPPORT', 'CONTENT', 'AUDITOR')

    const [orgs, users, activeSubs, pendingTransfers, openTickets, invoicesIssued, walletAgg, recentAudit] =
      await Promise.all([
        db.organization.count(),
        db.user.count({ where: { status: { not: 'DELETED' } } }),
        db.subscription.count({ where: { status: 'ACTIVE' } }),
        db.txn.count({ where: { status: 'PENDING_APPROVAL' } }),
        db.ticket.count({ where: { status: 'OPEN' } }),
        db.invoice.count({ where: { status: { in: ['ISSUED', 'SENT', 'PAID'] } } }),
        db.wallet.aggregate({ _sum: { balance: true } }),
        db.auditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: { actor: { select: { phone: true, name: true, systemRole: true } }, org: { select: { name: true } } },
        }),
      ])

    // MRR: مجموع قیمت پلن اشتراک‌های فعال
    const activeSubRows = await db.subscription.findMany({
      where: { status: 'ACTIVE' },
      include: { planVersion: { select: { price: true } } },
    })
    const mrr = activeSubRows.reduce((sum, s) => sum + Number(s.planVersion.price), 0)

    return jsonOk({
      orgs,
      users,
      activeSubs,
      mrr,
      pendingTransfers,
      openTickets,
      invoicesIssued,
      walletTotal: walletAgg._sum.balance ?? 0,
      recentAudit,
    })
  })
}
