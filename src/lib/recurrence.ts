// موتور فاکتورهای تکراری — دلتا ۵.۰-۱
// قالب‌های تکراری با برنامه زمانی؛ هر اجرا یک فاکتور واقعی با همان لایه‌محاسبه
// route رسمی فاکتور (مالیات سمت سرور با نرخ فعال، تخفیف خطی، سقف پلن) می‌سازد.
// قرارداد زمان‌بندی: nextRunAt همیشه به‌صورت مرز روز UTC نگهداری می‌شود؛
// پیشبرد برنامه از «تاریخ برنامه‌ریزی‌شده» انجام می‌شود نه از «لحظه اجرا» تا
// برنامه در صورت راه‌اندازی دیرهنگام سرور دچار رانش (drift) نشود.

import { db } from '@/lib/db'
import { ApiError } from './api'
import { withLock } from './lock'
import { getActiveTaxRate } from './tax'
import { assertCanCreateInvoice } from './entitlements'
import { logAudit } from './audit'
import { notifyOrg } from './notify'

// ─── اقلام قالب تکراری ───
export type RecurrenceItem = {
  description: string
  quantity: number
  unitPrice: number
  discount?: number
  unit?: string
}

// اعتبارسنجی و نرمال‌سازی اقلام — هم‌خوان با قواعد route فاکتور (بدون شکست سخت در UI)
export function parseRecurrenceItems(raw: string): RecurrenceItem[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('BAD_ITEMS_JSON')
  }
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 50) {
    throw new Error('BAD_ITEMS_SHAPE')
  }
  const items: RecurrenceItem[] = []
  for (const it of parsed) {
    const o = (it ?? {}) as Record<string, unknown>
    const description = typeof o.description === 'string' ? o.description.trim() : ''
    if (!description || description.length > 200) throw new Error('BAD_ITEM_DESCRIPTION')
    const quantity = Number(o.quantity)
    const unitPrice = Number(o.unitPrice)
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) throw new Error('BAD_ITEM_QUANTITY')
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 5e12) throw new Error('BAD_ITEM_PRICE')
    const discount = o.discount === undefined || o.discount === null ? 0 : Number(o.discount)
    if (!Number.isInteger(discount) || discount < 0 || discount > 100) throw new Error('BAD_ITEM_DISCOUNT')
    const unit = typeof o.unit === 'string' && o.unit.trim() ? o.unit.trim().slice(0, 30) : undefined
    items.push({ description, quantity, unitPrice, discount, unit })
  }
  return items
}

// محاسبه قلم‌ها — قرارداد یکسان با POST /api/invoices: total = round(qty × price × (1 − d/100))
export function computeItemsTotal(items: RecurrenceItem[]): { rows: (RecurrenceItem & { total: number })[]; subtotal: number } {
  const rows = items.map((it) => ({
    ...it,
    total: Math.round(it.quantity * it.unitPrice * (1 - (it.discount ?? 0) / 100)),
  }))
  const subtotal = rows.reduce((sum, it) => sum + it.total, 0)
  return { rows, subtotal }
}

// ─── تقویم برنامه‌ریزی ───
// روز هفته کارا: ۰=شنبه … ۶=جمعه (هفته کاری ایران)؛ JS: 0=یکشنبه … 6=شنبه
export function karaWeekdayOf(date: Date): number {
  return (date.getUTCDay() + 1) % 7
}

function karaToJsWeekday(k: number): number {
  return (k + 6) % 7
}

// اولین اجرای بعد از «after» (بدون احتساب خود آن لحظه)؛ عبور از endDate → null
export function nextRunFor(frequency: string, dayKey: number, after: Date, endDate?: Date | null): Date | null {
  if (frequency === 'WEEKLY') {
    const target = karaToJsWeekday(dayKey)
    const d = new Date(Date.UTC(after.getUTCFullYear(), after.getUTCMonth(), after.getUTCDate()))
    let delta = (target - d.getUTCDay() + 7) % 7
    if (delta === 0) delta = 7 // هفتگی: اجرای هم‌روزِ مرجع یعنی هفتهٔ بعد
    d.setUTCDate(d.getUTCDate() + delta)
    return endDate && d.getTime() > endDate.getTime() ? null : d
  }
  // MONTHLY — روز مشخص ماه (۱ تا ۲۸ در همه ماه‌ها وجود دارد)
  const candidate = new Date(Date.UTC(after.getUTCFullYear(), after.getUTCMonth(), dayKey))
  if (candidate.getTime() <= after.getTime()) candidate.setUTCMonth(candidate.getUTCMonth() + 1)
  return endDate && candidate.getTime() > endDate.getTime() ? null : candidate
}

export const RECURRENCE_FREQUENCIES = ['WEEKLY', 'MONTHLY'] as const

// اعتبارسنجی جفت (frequency, dayKey) — شکست سخت با ApiError تا handle آن را به 400 تبدیل کند
export function validateSchedule(frequency: string, dayKey: number): void {
  if (frequency === 'WEEKLY') {
    if (!Number.isInteger(dayKey) || dayKey < 0 || dayKey > 6) {
      throw new ApiError('روز هفته باید بین ۰ (شنبه) تا ۶ (جمعه) باشد', 400, 'BAD_SCHEDULE')
    }
  } else if (frequency === 'MONTHLY') {
    if (!Number.isInteger(dayKey) || dayKey < 1 || dayKey > 28) {
      throw new ApiError('روز ماه باید بین ۱ تا ۲۸ باشد', 400, 'BAD_SCHEDULE')
    }
  } else {
    throw new ApiError('دوره‌بندی فقط WEEKLY یا MONTHLY مجاز است', 400, 'BAD_SCHEDULE')
  }
}

// ─── اجرای پردازش سررسیدها ───
export type RunResult = {
  processed: number
  createdInvoiceIds: string[]
  skipped: number
  errors: number
}

// اجرا با قفل فرایندی تا دو محرک هم‌زمان (زمان‌بند + اجرای دستی) همان سررسید را
// دو فاکتور نسازند — قفل سراسری کافی است چون کل پردازش یک‌جا سریال می‌شود.
export async function runDueRecurrences(orgId?: string): Promise<RunResult> {
  return withLock('recurrence-run', async () => {
    const result: RunResult = { processed: 0, createdInvoiceIds: [], skipped: 0, errors: 0 }
    const now = new Date()

    const due = await db.recurrence.findMany({
      where: {
        active: true,
        paused: false,
        nextRunAt: { lte: now },
        ...(orgId ? { orgId } : {}),
      },
      orderBy: { nextRunAt: 'asc' },
      take: 200,
    })

    for (const r of due) {
      result.processed++
      try {
        // ۱) پایان دوره — برنامه بسته می‌شود (بدون فاکتور جدید)
        if (r.endDate && r.endDate.getTime() < now.getTime()) {
          await db.recurrence.update({ where: { id: r.id }, data: { active: false, lastStatus: 'ENDED', lastRunAt: now } })
          result.skipped++
          continue
        }

        // ۲) محاسبه اقلام و مالیات — همان قرارداد route فاکتور
        const items = parseRecurrenceItems(r.items)
        const { rows, subtotal } = computeItemsTotal(items)
        const taxRate = await getActiveTaxRate()
        const taxAmount = Math.round((subtotal * taxRate) / 100)
        const total = subtotal + taxAmount

        // ۳) سقف پلن فقط برای صدور خودکار — پرش با اعلان؛ برنامه پیش می‌رود
        if (r.autoIssue) {
          try {
            await assertCanCreateInvoice(r.orgId)
          } catch (quotaError) {
            await advanceAndStamp(r, now, 'QUOTA_EXCEEDED')
            await notifyOrg(
              r.orgId,
              'RECURRENCE_QUOTA',
              'اجرای فاکتور تکراری متوقف شد',
              `ساخت فاکتور تکراری «${r.title}» به دلیل تکمیل سقف پلن انجام نشد. برای ادامه خودکارسازی، پلن را ارتقا دهید.`,
            )
            result.skipped++
            continue
          }
        }

        // ۴) ساخت فاکتور — صدور خودکار: شماره و وضعیت ISSUED در تراکنش اتمی
        const invoice = await db.$transaction(
          async (tx) => {
            let number: number | null = null
            if (r.autoIssue) {
              const org = await tx.organization.update({
                where: { id: r.orgId },
                data: { invoiceSeq: { increment: 1 } },
                select: { invoiceSeq: true },
              })
              number = org.invoiceSeq
            }
            return tx.invoice.create({
              data: {
                orgId: r.orgId,
                customerId: r.customerId,
                status: r.autoIssue ? 'ISSUED' : 'DRAFT',
                number,
                issueDate: r.autoIssue ? r.nextRunAt : null,
                subtotal: BigInt(subtotal),
                taxRate,
                taxAmount: BigInt(taxAmount),
                total: BigInt(total),
                createdById: r.createdById,
                items: {
                  create: rows.map((it) => ({
                    description: it.description,
                    quantity: it.quantity,
                    unitPrice: BigInt(it.unitPrice),
                    discount: it.discount ?? 0,
                    unit: it.unit ?? null,
                    total: BigInt(it.total),
                  })),
                },
              },
            })
          },
          { maxWait: 20_000, timeout: 20_000 },
        )

        // ۵) پیشبرد برنامه + مهر اجرا
        await advanceAndStamp(r, now, 'OK')
        result.createdInvoiceIds.push(invoice.id)

        await logAudit({
          actorId: r.createdById,
          orgId: r.orgId,
          action: 'recurrence.generate',
          entity: 'invoice',
          entityId: invoice.id,
          after: { recurrenceId: r.id, title: r.title, total, taxRate, autoIssue: r.autoIssue, scheduledFor: r.nextRunAt.toISOString() },
        })
      } catch (error) {
        // خطای پردازش یک برنامه نباید بقیه را متوقف کند؛ پیشبرد + مهر خطا + اعلان
        result.errors++
        console.error('[recurrence] خطای اجرای برنامه', r.id, error)
        try {
          await advanceAndStamp(r, now, 'ERROR')
          await notifyOrg(
            r.orgId,
            'RECURRENCE_ERROR',
            'خطا در اجرای فاکتور تکراری',
            `پردازش برنامه «${r.title}» با خطا مواجه شد؛ در اجرای بعدی دوباره تلاش می‌شود.`,
          )
        } catch (stampError) {
          console.error('[recurrence] خطای ثبت وضعیت', r.id, stampError)
        }
      }
    }

    return result
  })
}

// پیشبرد nextRunAt + مهر وضعیت آخرین اجرا
// قرارداد «پرش به آینده»: در داون‌تایم یا تأخیر اجرا، دوره‌های ازدست‌رفته با یک
// فاکتور جبرانی پوشش داده می‌شوند و سررسید بعدی به نخستین تاریخ آینده می‌پرد —
// هرگز پیلان فاکتور (invoice storm) پس از راه‌اندازی دیرهنگام ساخته نمی‌شود.
async function advanceAndStamp(
  r: { id: string; frequency: string; dayKey: number; endDate: Date | null; nextRunAt: Date },
  now: Date,
  status: 'OK' | 'QUOTA_EXCEEDED' | 'ERROR',
) {
  // مبنای پیشبرد: هرکدام از تاریخ برنامه‌ریزی‌شده و «اکنون» جلوتر است
  // (اگر سررسید در داون‌تایم گذشته باشد، از اکنون محاسبه می‌شود)
  const base = now.getTime() > r.nextRunAt.getTime() ? now : r.nextRunAt
  const next = nextRunFor(r.frequency, r.dayKey, base, null)
  // عبور برنامهٔ بعدی از پایان دوره → بستن برنامه
  const ended = r.endDate && next !== null && next.getTime() > r.endDate.getTime()
  await db.recurrence.update({
    where: { id: r.id },
    data: {
      nextRunAt: next ?? r.nextRunAt,
      lastRunAt: now,
      lastStatus: ended ? 'ENDED' : status,
      active: ended ? false : r.active,
      runCount: status === 'OK' ? { increment: 1 } : undefined,
    },
  })
}
