import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { assertCanCreateInvoice, featuresOf, getOrgFeatures } from '@/lib/entitlements'
import { getActiveTaxRate } from '@/lib/tax'
import { logAudit, logEvent } from '@/lib/audit'

const INVOICE_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']

type ItemInput = {
  description?: string
  quantity?: number | string
  unitPrice?: number | string
  discount?: number | string // دلتا ۵.۰-۲: تخفیف خطی درصدی
  unit?: string // دلتا ۵.۰-۲: واحد شمارش
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const status = req.nextUrl.searchParams.get('status')
    const invoices = await db.invoice.findMany({
      where: {
        orgId: org.id,
        ...(status && ['QUOTE', 'DRAFT', 'ISSUED', 'SENT', 'PAID', 'CANCELED'].includes(status) ? { status } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { customer: { select: { name: true } } },
    })
    return jsonOk({ invoices })
  })
}

// ایجاد فاکتور پیش‌نویس — محاسبه مالیات همیشه سمت سرور با نرخ فعال دیتابیس
export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...INVOICE_ROLES)
    // دلتا ۴.۰-۱: kind=QUOTE پیشفاکتور می‌سازد — از سقف فاکتور ماه مستثنا، بدون شماره و صدور
    const body = await readJson<{ customerId?: string; items?: ItemInput[]; dueDate?: string; kind?: 'QUOTE' }>(req)
    const isQuote = body.kind === 'QUOTE'
    // سقف فاکتور فقط برای فاکتور واقعی (نه پیشفاکتور) اعمال می‌شود
    const features = isQuote
      ? featuresOf((await getOrgFeatures(org.id)).subscription)
      : await assertCanCreateInvoice(org.id)

    if (!body.customerId) throw new ApiError('انتخاب مشتری الزامی است', 400, 'NO_CUSTOMER')
    const customer = await db.customer.findUnique({ where: { id: body.customerId } })
    if (!customer || customer.orgId !== org.id || customer.deletedAt) {
      throw new ApiError('مشتری یافت نشد', 404)
    }

    const rawItems = body.items ?? []
    if (rawItems.length < 1 || rawItems.length > 50) {
      throw new ApiError('حداقل یک قلم و حداکثر ۵۰ قلم برای فاکتور مجاز است', 400, 'BAD_ITEMS')
    }
    const items = rawItems.map((it) => {
      const description = (it.description ?? '').trim()
      if (!description || description.length > 200) {
        throw new ApiError('شرح هر قلم الزامی است (حداکثر ۲۰۰ نویسه)', 400, 'BAD_ITEMS')
      }
      const quantity = Number(it.quantity)
      const unitPrice = Number(it.unitPrice)
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
        throw new ApiError('تعداد باید عدد صحیح بین ۱ تا ۱۰٬۰۰۰ باشد', 400, 'BAD_ITEMS')
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 5e12) {
        throw new ApiError('قیمت واحد نامعتبر است', 400, 'BAD_ITEMS')
      }
      // دلتا ۵.۰-۲: تخفیف درصدی اختیاری — رشته فارسی/خالی هم پذیرفته می‌شود
      const discount = it.discount === undefined || it.discount === null || it.discount === '' ? 0 : Number(it.discount)
      if (!Number.isInteger(discount) || discount < 0 || discount > 100) {
        throw new ApiError('تخفیف باید عدد صحیح بین ۰ تا ۱۰۰ باشد', 400, 'BAD_ITEMS')
      }
      const unit = typeof it.unit === 'string' && it.unit.trim() ? it.unit.trim().slice(0, 30) : null
      // قرارداد سراسری محاسبه: رند سمت سرور — round(qty × price × (1 − d/100))
      const total = Math.round(quantity * unitPrice * (1 - discount / 100))
      return { description, quantity, unitPrice, discount, unit, total }
    })

    const subtotal = items.reduce((sum, it) => sum + it.total, 0)
    const taxRate = await getActiveTaxRate()
    const taxAmount = Math.round((subtotal * taxRate) / 100)
    const total = subtotal + taxAmount

    const invoice = await db.$transaction(
      async (tx) => {
        const created = await tx.invoice.create({
          data: {
            orgId: org.id,
            customerId: customer.id,
            // دلتا ۴.۰-۱: پیشفاکتور با وضعیت QUOTE ساخته می‌شود — پس از پذیرش، به فاکتور تبدیل می‌شود
            status: isQuote ? 'QUOTE' : 'DRAFT',
            subtotal: BigInt(subtotal),
            taxRate,
            taxAmount: BigInt(taxAmount),
            total: BigInt(total),
            dueDate: body.dueDate ? new Date(body.dueDate) : null,
            createdById: user.id,
            items: {
              create: items.map((it) => ({
                description: it.description,
                quantity: it.quantity,
                unitPrice: BigInt(it.unitPrice),
                discount: it.discount,
                unit: it.unit,
                total: BigInt(it.total),
              })),
            },
          },
          include: { items: true, customer: { select: { name: true } } },
        })
        return created
      },
      { maxWait: 20_000, timeout: 20_000 },
    )

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: isQuote ? 'quote.create' : 'invoice.create',
      entity: 'invoice',
      entityId: invoice.id,
      after: { customerId: customer.id, subtotal, taxRate, total, items: items.length, kind: isQuote ? 'QUOTE' : 'INVOICE', maxInvoicesPerMonth: features.maxInvoicesPerMonth, hasDiscount: items.some((it) => it.discount > 0) },
    })
    await logEvent(isQuote ? 'quote_created' : 'invoice_created', org.id, user.id, { total })

    return jsonOk({ invoice })
  })
}
