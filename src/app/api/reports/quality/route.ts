import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logEvent } from '@/lib/audit'
import { dataQualityScan } from '@/lib/smart'

/*
  اسکنر سلامت داده (نسخه ۱۰.۰) — کشف زودهنگام مسائل کیفیت داده سازمان.
  طراحی: عکس سبک داده از چهار کوئری موازی (مشتری‌ها، فاکتورها، هزینه‌ها، چک‌ها)
  با سقف take محدود؛ تحلیل کاملاً قطعی با موتور محض dataQualityScan —
  بدون مدل زبانی، بدون حالت جانبی، خروجی تکرارپذیر.
  دسترسی: همه اعضای سازمان (فقط خواندن) — هیچ مطلبی تغییر نمی‌کند.
*/

const DAY_MS = 24 * 60 * 60 * 1000

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const now = new Date()
    const draftCut = new Date(now.getTime() - 30 * DAY_MS)

    const [customers, invoices, expenseGroups, bounced] = await Promise.all([
      db.customer.findMany({
        where: { orgId: org.id },
        select: { id: true, name: true, phone: true, email: true },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      }),
      db.invoice.findMany({
        where: { orgId: org.id, status: { not: 'QUOTE' } },
        select: { status: true, dueDate: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      }),
      db.expense.groupBy({
        by: ['category'],
        where: { orgId: org.id },
        _sum: { amount: true },
      }),
      db.cheque.count({ where: { orgId: org.id, status: 'BOUNCED' } }),
    ])

    // شمارش‌های فاکتوری از یک لیست — بدون کوئری اضافه
    let oldDraftCount = 0
    let missingDueDateCount = 0
    let overdueCount = 0
    for (const inv of invoices) {
      if (inv.status === 'DRAFT' && inv.createdAt < draftCut) oldDraftCount += 1
      if ((inv.status === 'ISSUED' || inv.status === 'SENT') && !inv.dueDate) missingDueDateCount += 1
      if ((inv.status === 'ISSUED' || inv.status === 'SENT') && inv.dueDate && inv.dueDate < now) overdueCount += 1
    }

    const expenseTotal = expenseGroups.reduce((a, g) => a + Number(g._sum.amount ?? 0), 0)
    const expenseOther = Number(expenseGroups.find((g) => g.category === 'OTHER')?._sum.amount ?? 0)

    const report = dataQualityScan({
      customers,
      oldDraftCount,
      missingDueDateCount,
      overdueCount,
      expenseTotal,
      expenseOther,
      chequesBounced: bounced,
    })

    void logEvent('quality_scanned', org.id)

    return jsonOk({ report })
  })
}
