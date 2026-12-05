import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import {
  computeItemsTotal,
  nextRunFor,
  parseRecurrenceItems,
  validateSchedule,
} from '@/lib/recurrence'

// فاکتورهای تکراری (دلتا ۵.۰-۱) — فهرست + ساخت برنامه جدید
const MANAGE_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'OPERATOR']

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const rows = await db.recurrence.findMany({
      where: { orgId: org.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { customer: { select: { id: true, name: true } } },
    })
    // جداسازی اقلام JSON با تحمل خطا — قالب خراب هرگز فهرست را نمی‌شکند
    const recurrences = rows.map((r) => {
      let items: unknown[] = []
      try {
        const parsed: unknown = JSON.parse(r.items)
        if (Array.isArray(parsed)) items = parsed
      } catch {
        items = []
      }
      let subtotal = 0
      try {
        subtotal = computeItemsTotal(parseRecurrenceItems(r.items)).subtotal
      } catch {
        subtotal = 0
      }
      return { ...r, items, subtotal }
    })
    return jsonOk({ recurrences })
  })
}

type CreateBody = {
  customerId?: string
  title?: string
  items?: { description?: string; quantity?: number | string; unitPrice?: number | string; discount?: number | string; unit?: string }[]
  frequency?: string
  dayKey?: number | string
  autoIssue?: boolean
  startDate?: string // ISO — اختیاری؛ پیش‌فرض: اولین سررسید طبق تقویم از اکنون
  endDate?: string | null
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...MANAGE_ROLES)
    const body = await readJson<CreateBody>(req)

    if (!body.customerId) throw new ApiError('انتخاب مشتری الزامی است', 400, 'NO_CUSTOMER')
    const customer = await db.customer.findUnique({ where: { id: body.customerId } })
    if (!customer || customer.orgId !== org.id || customer.deletedAt) {
      throw new ApiError('مشتری یافت نشد', 404)
    }

    const title = (body.title ?? '').trim()
    if (!title || title.length > 120) {
      throw new ApiError('عنوان برنامه الزامی است (حداکثر ۱۲۰ نویسه)', 400, 'BAD_TITLE')
    }

    // اقلام — همان قواعد سخت‌گیرانه route فاکتور
    const normalizedInput = (body.items ?? []).map((it) => ({
      description: typeof it.description === 'string' ? it.description : '',
      quantity: Number(it.quantity),
      unitPrice: Number(it.unitPrice),
      discount: it.discount === undefined || it.discount === '' || it.discount === null ? 0 : Number(it.discount),
      unit: typeof it.unit === 'string' && it.unit.trim() ? it.unit.trim().slice(0, 30) : undefined,
    }))
    if (normalizedInput.length < 1 || normalizedInput.length > 50) {
      throw new ApiError('حداقل یک قلم و حداکثر ۵۰ قلم مجاز است', 400, 'BAD_ITEMS')
    }
    for (const it of normalizedInput) {
      if (!it.description || it.description.length > 200) {
        throw new ApiError('شرح هر قلم الزامی است (حداکثر ۲۰۰ نویسه)', 400, 'BAD_ITEMS')
      }
      if (!Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > 10000) {
        throw new ApiError('تعداد باید عدد صحیح بین ۱ تا ۱۰٬۰۰۰ باشد', 400, 'BAD_ITEMS')
      }
      if (!Number.isFinite(it.unitPrice) || it.unitPrice < 0 || it.unitPrice > 5e12) {
        throw new ApiError('قیمت واحد نامعتبر است', 400, 'BAD_ITEMS')
      }
      if (!Number.isInteger(it.discount) || it.discount < 0 || it.discount > 100) {
        throw new ApiError('تخفیف باید عدد صحیح بین ۰ تا ۱۰۰ باشد', 400, 'BAD_ITEMS')
      }
    }
    const items = parseRecurrenceItems(JSON.stringify(normalizedInput))

    const frequency = String(body.frequency ?? '')
    const dayKey = Number(body.dayKey)
    validateSchedule(frequency, dayKey)

    const autoIssue = body.autoIssue !== false

    // تاریخ‌ها — startDate اختیاری (برای هم‌ترازی برنامه در تست/مهاجرت)
    let nextRunAt = nextRunFor(frequency, dayKey, new Date())
    if (body.startDate) {
      const start = new Date(String(body.startDate))
      if (Number.isNaN(start.getTime())) throw new ApiError('تاریخ شروع نامعتبر است', 400, 'BAD_DATE')
      nextRunAt = nextRunFor(frequency, dayKey, start)
      if (!nextRunAt) throw new ApiError('تاریخ شروع با پایان دوره در تضاد است', 400, 'BAD_DATE')
    } else if (!nextRunAt) {
      throw new ApiError('محاسبه سررسید اول ناموفق بود', 400, 'BAD_DATE')
    }

    let endDate: Date | null = null
    if (body.endDate) {
      endDate = new Date(String(body.endDate))
      if (Number.isNaN(endDate.getTime())) throw new ApiError('تاریخ پایان نامعتبر است', 400, 'BAD_DATE')
    }

    const { subtotal } = computeItemsTotal(items)

    const recurrence = await db.recurrence.create({
      data: {
        orgId: org.id,
        customerId: customer.id,
        title,
        items: JSON.stringify(items),
        frequency,
        dayKey,
        autoIssue,
        active: true,
        nextRunAt,
        endDate,
        createdById: user.id,
      },
      include: { customer: { select: { id: true, name: true } } },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'recurrence.create',
      entity: 'recurrence',
      entityId: recurrence.id,
      after: { title, frequency, dayKey, autoIssue, subtotal, nextRunAt: nextRunAt.toISOString(), items: items.length },
    })

    return jsonOk({ recurrence: { ...recurrence, items, subtotal } })
  })
}
