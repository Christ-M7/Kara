import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'

/*
  خروجی CSV فاکتورهای سازمان (دلتا ۳.۵-۴) — سازگار با اکسل فارسی:
  BOM UTF-8 (\uFEFF) + جداکننده کاما + اعداد بدون جداکننده هزارگان.
  برای تمام اعضای سازمان (همان سطح دسترسی مشاهده لیست).
*/
const INVOICE_STATUS_FA: Record<string, string> = {
  DRAFT: 'پیش‌نویس',
  ISSUED: 'صادرشده',
  SENT: 'ارسال به مؤدیان',
  PAID: 'پرداخت‌شده',
  CANCELED: 'ابطال‌شده',
}

function csvCell(value: string | number | null): string {
  if (value === null) return ''
  const s = String(value)
  // گارد تزریق فرمول اکسل: شروع با = + - @ خنثی می‌شود
  if (/^[=+\-@]/.test(s)) return `'${s.replace(/"/g, '""')}`
  return `"${s.replace(/"/g, '""')}"`
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const invoices = await db.invoice.findMany({
      where: { orgId: org.id },
      orderBy: { createdAt: 'desc' },
      take: 5000,
      include: { customer: { select: { name: true } } },
    })

    const header = ['شماره', 'وضعیت', 'مشتری', 'جمع اقلام (تومان)', 'نرخ مالیات', 'مالیات (تومان)', 'مبلغ کل (تومان)', 'تاریخ صدور', 'تاریخ سررسید', 'کد رهگیری مؤدیان']
    const lines = [header.map(csvCell).join(',')]

    for (const inv of invoices) {
      lines.push(
        [
          inv.number ?? null,
          INVOICE_STATUS_FA[inv.status] ?? inv.status,
          inv.customer.name,
          Number(inv.subtotal),
          inv.taxRate,
          Number(inv.taxAmount),
          Number(inv.total),
          inv.issueDate ? inv.issueDate.toISOString().slice(0, 10) : null,
          inv.dueDate ? inv.dueDate.toISOString().slice(0, 10) : null,
          inv.moadianRef,
        ]
          .map(csvCell)
          .join(','),
      )
    }

    const csv = '\uFEFF' + lines.join('\r\n')
    return new Response(csv, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="kara-invoices.csv"`,
        'cache-control': 'no-store',
      },
    })
  })
}
