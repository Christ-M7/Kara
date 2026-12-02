import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'

// نام ماه‌های فارسی — نمایش MVP بر پایه ماه میلادی با نام فارسی
// (بازطراحی شمسی دقیق در فاز بعدی با تبدیل جلالی انجام می‌شود)
const FA_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند']

// آمار داشبورد سازمان + ماده خام چک‌لیست فعال‌سازی + داده نمودارها
export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)

    const now = new Date()
    const monthStart = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1))

    // مرز UTC شش ماه اخیر (k=5..0) برای سری روند درآمد
    const monthBounds = Array.from({ length: 6 }, (_, idx) => {
      const k = 5 - idx
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1))
      const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k + 1, 1))
      return { label: FA_MONTHS[start.getUTCMonth()], start, end }
    })

    // هسته آماری در یک Promise.all موازی برای کارایی
    const [core, revenueAggs, statusAgg, topGroups] = await Promise.all([
      // آمار اصلی داشبورد (فیلدهای فعلی — حفظ کامل قرارداد)
      Promise.all([
        db.customer.count({ where: { orgId: org.id, deletedAt: null } }),
        db.invoice.count({ where: { orgId: org.id, createdAt: { gte: monthStart } } }),
        db.invoice.count({ where: { orgId: org.id } }),
        db.invoice.count({ where: { orgId: org.id, status: 'SENT' } }),
        db.orgMember.count({ where: { orgId: org.id, status: 'ACTIVE' } }),
        db.wallet.findUnique({ where: { orgId: org.id } }),
        db.txn.count({
          where: { orgId: org.id, status: 'SUCCESS', kind: { in: ['TOPUP_GATEWAY', 'TOPUP_TRANSFER'] } },
        }),
      ]),
      // دو aggregate برای هر ماه: صادرشده (ساخت غیر DRAFT در همان ماه) و پرداخت‌شده (paidAt در همان ماه)
      Promise.all(
        monthBounds.flatMap((m) => [
          db.invoice.aggregate({
            where: { orgId: org.id, status: { not: 'DRAFT' }, createdAt: { gte: m.start, lt: m.end } },
            _sum: { total: true },
          }),
          db.invoice.aggregate({
            where: { orgId: org.id, paidAt: { gte: m.start, lt: m.end } },
            _sum: { total: true },
          }),
        ]),
      ),
      // گروه‌بندی چهار وضعیت اصلی با چهار count موازی
      Promise.all([
        db.invoice.count({ where: { orgId: org.id, status: 'DRAFT' } }),
        db.invoice.count({ where: { orgId: org.id, status: 'ISSUED' } }),
        db.invoice.count({ where: { orgId: org.id, status: 'SENT' } }),
        db.invoice.count({ where: { orgId: org.id, status: 'PAID' } }),
      ]),
      // ۵ مشتری با بیشترین جمع فاکتور (customerId در اسکیمای فعلی الزامی است؛ اگر در آینده nullable شد باید فیلتر شود)
      db.invoice.groupBy({
        by: ['customerId'],
        where: { orgId: org.id },
        _sum: { total: true },
        orderBy: { _sum: { total: 'desc' } },
        take: 5,
      }),
    ])

    const [customersCount, invoicesThisMonth, invoicesTotal, moadianSent, membersCount, wallet, hasTopupEver] = core
    const [draftCount, issuedCount, sentCount, paidCount] = statusAgg

    // سری روند — خروجی number (نه BigInt)
    const revenueSeries = monthBounds.map((m, idx) => ({
      month: m.label,
      issued: Number(revenueAggs[idx * 2]._sum?.total ?? BigInt(0)),
      paid: Number(revenueAggs[idx * 2 + 1]._sum?.total ?? BigInt(0)),
    }))

    const statusCounts = [
      { status: 'DRAFT', count: draftCount },
      { status: 'ISSUED', count: issuedCount },
      { status: 'SENT', count: sentCount },
      { status: 'PAID', count: paidCount },
    ]

    // نام مشتری‌های برتر — یک کوئری سبک روی شناسه‌های گروه‌بندی‌شده
    const customerIds = topGroups.map((g) => g.customerId)
    const customers = customerIds.length
      ? await db.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } })
      : []
    const nameOf = new Map(customers.map((c) => [c.id, c.name]))
    const topCustomers = topGroups.map((g) => ({
      name: nameOf.get(g.customerId) ?? '—',
      total: Number(g._sum?.total ?? BigInt(0)),
    }))

    return jsonOk({
      customersCount,
      invoicesThisMonth,
      invoicesTotal,
      moadianSent,
      membersCount,
      walletBalance: wallet?.balance ?? 0,
      hasTopupEver: hasTopupEver > 0,
      revenueSeries,
      statusCounts,
      topCustomers,
    })
  })
}
