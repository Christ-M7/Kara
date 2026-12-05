import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { monthWindow } from '@/lib/jalali'

/*
  خروجی CSV گزارش مالیات ارزش افزوده — دلتا ۵.۰-۳
  سازگار با اکسل فارسی: BOM UTF-8 (\uFEFF) + کاما + گارد تزریق فرمول.
  ردیف پایانی: جمع دوره برای ورود مستقیم به اظهارنامه.
*/

const VAT_STATUS_FA: Record<string, string> = {
  ISSUED: 'صادرشده',
  SENT: 'ارسال به مؤدیان',
  PAID: 'پرداخت‌شده',
}

function csvCell(value: string | number | null): string {
  if (value === null) return ''
  const s = String(value)
  if (/^[=+\-@]/.test(s)) return `'${s.replace(/"/g, '""')}`
  return `"${s.replace(/"/g, '""')}"`
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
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

    const header = ['شماره', 'وضعیت', 'مشتری', 'تاریخ صدور', 'جمع اقلام (تومان)', 'نرخ مالیات', 'مالیات (تومان)', 'مبلغ کل (تومان)', 'کد رهگیری مؤدیان']
    const lines: string[] = [header.map(csvCell).join(',')]

    let subtotalSum = 0
    let taxSum = 0
    let totalSum = 0
    for (const inv of invoices) {
      subtotalSum += Number(inv.subtotal)
      taxSum += Number(inv.taxAmount)
      totalSum += Number(inv.total)
      lines.push(
        [
          inv.number ?? null,
          VAT_STATUS_FA[inv.status] ?? inv.status,
          inv.customer.name,
          inv.issueDate ? inv.issueDate.toISOString().slice(0, 10) : null,
          Number(inv.subtotal),
          inv.taxRate,
          Number(inv.taxAmount),
          Number(inv.total),
          inv.moadianRef ?? null,
        ]
          .map(csvCell)
          .join(','),
      )
    }
    lines.push([null, 'جمع دوره', null, null, subtotalSum, null, taxSum, totalSum, null].map(csvCell).join(','))

    const body = '\uFEFF' + lines.join('\r\n')
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="kara-vat-${w.key}.csv"`,
      },
    })
  })
}
