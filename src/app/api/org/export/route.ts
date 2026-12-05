import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

// خروجی کامل داده سازمان — جریان حریم خصوصی (قابل حمل در قالب JSON)
export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, 'OWNER', 'ADMIN')
    const [members, customers, invoices, wallet, txns, subscriptions, expenses, cheques] = await Promise.all([
      db.orgMember.findMany({ where: { orgId: org.id }, include: { user: { select: { phone: true, name: true } } } }),
      db.customer.findMany({ where: { orgId: org.id } }),
      db.invoice.findMany({ where: { orgId: org.id }, include: { items: true, payments: true } }),
      db.wallet.findUnique({ where: { orgId: org.id } }),
      db.txn.findMany({ where: { orgId: org.id } }),
      db.subscription.findMany({ where: { orgId: org.id }, include: { planVersion: { include: { plan: true } } } }),
      // دلتا ۵.۰-۷: هزینه‌ها و چک‌ها در پشتیبان — بازیابی کامل (دلتا ۵.۰-۷ در org/import)
      db.expense.findMany({ where: { orgId: org.id } }),
      db.cheque.findMany({ where: { orgId: org.id } }),
    ])

    const data = {
      exportedAt: new Date().toISOString(),
      org: { id: org.id, name: org.name, status: org.status },
      members,
      customers,
      invoices,
      wallet,
      txns,
      subscriptions,
      expenses,
      cheques,
    }

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'org.data_export',
      entity: 'organization',
      entityId: org.id,
    })

    const body = JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? Number(v) : v))
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="kara-org-export.json"`,
      },
    })
  })
}
