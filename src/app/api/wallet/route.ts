import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'

// موجودی کیف پول + ۱۰۰ رکورد آخر دفترچه دوطرفه
export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const [wallet, entries, pending] = await Promise.all([
      db.wallet.findUnique({ where: { orgId: org.id } }),
      db.ledgerEntry.findMany({
        where: { txn: { orgId: org.id } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { txn: { select: { kind: true, status: true, method: true, createdAt: true } } },
      }),
      db.txn.findMany({
        where: { orgId: org.id, status: { in: ['PENDING', 'PENDING_APPROVAL'] } },
        orderBy: { createdAt: 'desc' },
        include: { org: { select: { name: true } } },
      }),
    ])
    return jsonOk({ balance: wallet?.balance ?? 0, entries, pending })
  })
}
