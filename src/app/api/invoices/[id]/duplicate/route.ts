import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

/*
  کپی فاکتور به‌عنوان پیش‌نویس جدید (دلتا ۳.۵-۴) — اقلام و مشتری حفظ می‌شوند،
  شماره/وضعیت/مالیات بر اساس نرخ فعال هنگام صدورِ آینده صفر و DRAFT می‌شود.
  مالیات در صدورِ پیش‌نویسِ جدید دوباره با نرخ روز محاسبه می‌شود (قانون: مالیات فقط سرور).
*/
const INVOICE_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...INVOICE_ROLES)

    const source = await db.invoice.findUnique({
      where: { id },
      include: { items: true, customer: { select: { id: true, name: true } } },
    })
    if (!source || source.orgId !== org.id) throw new ApiError('فاکتور یافت نشد', 404)

    const created = await db.invoice.create({
      data: {
        orgId: org.id,
        customerId: source.customerId,
        status: 'DRAFT',
        subtotal: source.subtotal,
        taxRate: source.taxRate,
        taxAmount: BigInt(0),
        total: source.subtotal, // پیش‌نویس کپی: مبلغ پایه بدون مالیات تا صدور با نرخ روز
        dueDate: null,
        createdById: user.id,
        items: {
          create: source.items.map((it) => ({
            description: it.description,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            // دلتا ۵.۰-۲: تخفیف و واحد در کپی حفظ می‌شوند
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
      action: 'invoice.duplicate',
      entity: 'invoice',
      entityId: created.id,
      before: { sourceId: source.id, sourceNumber: source.number },
      after: { items: source.items.length, subtotal: Number(source.subtotal) },
    })

    return jsonOk({ invoice: created })
  })
}
