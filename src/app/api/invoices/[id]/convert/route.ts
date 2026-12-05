import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit, logEvent } from '@/lib/audit'

/*
  تبدیل پیشفاکتور به فاکتور واقعی (دلتا ۴.۰-۱) — پیشفاکتور دستنخورده می‌ماند و
  یک پیش‌نویس فاکتور با ارجاع به ریشه ساخته می‌شود؛ مالیات هنگام صدور با نرخ روز محاسبه می‌شود.
*/
const INVOICE_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...INVOICE_ROLES)

    const quote = await db.invoice.findUnique({
      where: { id },
      include: { items: true, customer: { select: { id: true, name: true } } },
    })
    if (!quote || quote.orgId !== org.id) throw new ApiError('پیشفاکتور یافت نشد', 404)
    if (quote.status !== 'QUOTE') {
      throw new ApiError('تبدیل فقط برای پیشفاکتور مجاز است', 400, 'BAD_STATUS')
    }

    const created = await db.invoice.create({
      data: {
        orgId: org.id,
        customerId: quote.customerId,
        status: 'DRAFT',
        convertedFromId: quote.id,
        subtotal: quote.subtotal,
        taxRate: quote.taxRate,
        taxAmount: BigInt(0), // مالیات هنگام صدور با نرخ روز
        total: quote.subtotal,
        dueDate: null,
        createdById: user.id,
        items: {
          create: quote.items.map((it) => ({
            description: it.description,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            // دلتا ۵.۰-۲: تخفیف و واحد در تبدیل پیشفاکتور حفظ می‌شوند
            discount: it.discount,
            unit: it.unit,
            total: it.total,
          })),
        },
      },
      include: { items: true, customer: { select: { name: true } } },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'quote.convert',
      entity: 'invoice',
      entityId: created.id,
      before: { quoteId: quote.id },
      after: { items: quote.items.length, subtotal: Number(quote.subtotal) },
    })
    await logEvent('quote_converted', org.id, user.id, { quoteId: quote.id, invoiceId: created.id })

    return jsonOk({ invoice: created })
  })
}
