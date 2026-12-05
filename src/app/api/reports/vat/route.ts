import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { monthWindow } from '@/lib/jalali'
import { logAudit } from '@/lib/audit'

/*
  گزارش دوره‌ای مالیات بر ارزش افزوده — دلتا ۵.۰-۳
  ورودی: کلید ماه میلادی YYYY-MM (مرز UTC؛ برچسب شمسی) — قرارداد مشترک با گزارش تحلیلی.
  پایه گزارش: فاکتورهای صادرشده در دوره با وضعیت ISSUED | SENT | PAID
  (پیش‌نویس، پیشفاکتور و ابطال‌شده در اظهارنامه مالیاتی محسوب نمی‌شوند).
  خروجی: ردیف فاکتورها + جمع‌های دوره + ردستکت تخفیف‌ها برای گزارش ماده ۱۷.
*/

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req)
    const key = req.nextUrl.searchParams.get('month')
    const w = monthWindow(key)
    if (!w) throw new ApiError('پارامتر ماه نامعتبر است؛ قالب صحیح YYYY-MM', 400, 'BAD_MONTH')

    const invoices = await db.invoice.findMany({
      where: {
        orgId: org.id,
        issueDate: { gte: w.start, lt: w.end },
        status: { in: ['ISSUED', 'SENT', 'PAID'] },
      },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
      take: 2000,
      include: { customer: { select: { name: true } } },
    })

    let subtotalSum = 0
    let taxSum = 0
    let totalSum = 0
    // ردستکت تخفیف خطی: round(qty × price) − total  (نرخ ۰ یعنی بدون تخفیف)
    let discountSum = 0
    const rows = invoices.map((inv) => {
      subtotalSum += Number(inv.subtotal)
      taxSum += Number(inv.taxAmount)
      totalSum += Number(inv.total)
      return {
        id: inv.id,
        number: inv.number,
        status: inv.status,
        customerName: inv.customer.name,
        issueDate: inv.issueDate ? inv.issueDate.toISOString().slice(0, 10) : null,
        subtotal: Number(inv.subtotal),
        taxRate: inv.taxRate,
        taxAmount: Number(inv.taxAmount),
        total: Number(inv.total),
        moadianRef: inv.moadianRef,
      }
    })

    // تخفیف‌ها از اقلام — یک کوئری مجزا فقط وقتی فاکتور در دوره وجود دارد
    if (invoices.length > 0) {
      const items = await db.invoiceItem.findMany({
        where: { invoiceId: { in: invoices.map((i) => i.id) }, discount: { gt: 0 } },
        select: { quantity: true, unitPrice: true, total: true },
        take: 20000,
      })
      discountSum = items.reduce((sum, it) => sum + (Math.round(Number(it.unitPrice) * it.quantity) - Number(it.total)), 0)
    }

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'report.vat',
      entity: 'report',
      entityId: w.key,
      after: { invoices: rows.length, taxSum, totalSum },
    })

    return jsonOk({
      month: w.key,
      label: w.label,
      rows,
      summary: { invoicesCount: rows.length, subtotalSum, discountSum, taxSum, totalSum },
    })
  })
}
