import { type NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { PERIOD_DAYS } from '@/lib/config'
import { addDays } from '@/lib/subscription'

/*
  بازیابی پشتیبان سازمان — دلتا ۵.۰-۷
  ورودی: فایل خروجی JSON (دلتای org/export). خروجی بازیابی، سازمان «جدید» است
  (هیچ رکوردی رونویسی نمی‌شود) و کاربر فعلی مالک آن می‌شود.
  مرز مالی: کیف پول، تراکنش‌ها، اشتراک‌ها و زنجیره دفترچه بازیابی نمی‌شوند —
  این رکوردها اثر مالی واقعی دارند و بازسازی آن‌ها بدون ریل بانکی باعث دوگانگی حساب می‌شود.
  مشتری‌ها، فاکتورها (با اقلام، تخفیف، پرداخت‌ها)، هزینه‌ها و چک‌ها با شماره/وضعیت/تاریخ اصلی بازسازی می‌شوند.
*/

const AMOUNT_MAX = 5e12

// ─── اعتبارسنجی سخت‌گیرانه با zod ───
const itemSchema = z.object({
  description: z.string().min(1).max(200),
  quantity: z.number().int().min(1).max(10000),
  unitPrice: z.number().min(0).max(AMOUNT_MAX),
  discount: z.number().int().min(0).max(100).optional().default(0),
  unit: z.string().max(30).nullable().optional().default(null),
  total: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
})

const paymentSchema = z.object({
  method: z.string().max(40),
  amount: z.number().min(0).max(AMOUNT_MAX),
  status: z.string().max(20),
  paidAt: z.string().optional().nullable(),
})

const invoiceSchema = z.object({
  customerId: z.string().min(1).max(64),
  number: z.number().int().min(0).max(1e9).nullable().optional().default(null),
  status: z.enum(['QUOTE', 'DRAFT', 'ISSUED', 'SENT', 'PAID', 'CANCELED']),
  subtotal: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
  taxRate: z.number().int().min(0).max(100),
  taxAmount: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
  total: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
  issueDate: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  paidAt: z.string().optional().nullable(),
  moadianRef: z.string().max(60).nullable().optional().default(null),
  moadianStatus: z.string().max(40).nullable().optional().default(null),
  moadianSentAt: z.string().optional().nullable(),
  createdAt: z.string().optional().nullable(),
  items: z.array(itemSchema).min(1).max(100),
  payments: z.array(paymentSchema).max(200).optional().default([]),
})

const customerSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  phone: z.string().max(20).nullable().optional().default(null),
  email: z.string().max(120).nullable().optional().default(null),
  note: z.string().max(1000).nullable().optional().default(null),
  createdAt: z.string().optional().nullable(),
})

const expenseSchema = z.object({
  title: z.string().min(1).max(150),
  category: z.enum(['RENT', 'SALARY', 'UTILITY', 'MARKETING', 'TAX', 'EQUIPMENT', 'OTHER']),
  amount: z.number().min(0).max(AMOUNT_MAX),
  spentAt: z.string(),
  note: z.string().max(500).nullable().optional().default(null),
  createdAt: z.string().optional().nullable(),
})

const chequeSchema = z.object({
  direction: z.enum(['RECEIVED', 'ISSUED']),
  partyName: z.string().min(1).max(120),
  amount: z.number().min(0).max(AMOUNT_MAX),
  bankName: z.string().min(1).max(80),
  chequeNo: z.string().min(1).max(40),
  dueDate: z.string(),
  status: z.enum(['IN_HAND', 'CLEARED', 'BOUNCED', 'CANCELED']),
  note: z.string().max(500).nullable().optional().default(null),
  createdAt: z.string().optional().nullable(),
  updatedAt: z.string().optional().nullable(),
})

const backupSchema = z.object({
  org: z.object({ name: z.string().min(1).max(120) }),
  customers: z.array(customerSchema).max(2000),
  invoices: z.array(invoiceSchema).max(5000),
  expenses: z.array(expenseSchema).max(2000).optional().default([]),
  cheques: z.array(chequeSchema).max(2000).optional().default([]),
})

function safeDate(raw: string | null | undefined): Date | null {
  if (!raw) return null
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const body = await readJson<{ backup?: unknown }>(req)
    const parsed = backupSchema.safeParse(body.backup)
    if (!parsed.success) {
      throw new ApiError('ساختار فایل پشتیبان معتبر نیست — از خروجی رسمی کارا استفاده کنید', 400, 'BAD_BACKUP')
    }
    const backup = parsed.data

    // گارد شناسه‌های مشتری تکراری داخل خود فایل
    const seenIds = new Set<string>()
    for (const c of backup.customers) {
      if (seenIds.has(c.id)) throw new ApiError(`شناسه مشتری تکراری در فایل پشتیبان: ${c.id}`, 400, 'BAD_BACKUP')
      seenIds.add(c.id)
    }

    let importedInvoices = 0
    let importedItems = 0
    let importedPayments = 0

    const org = await db.$transaction(
      async (tx) => {
        const newOrg = await tx.organization.create({
          data: { name: `${backup.org.name} (بازیابی ${new Date().toISOString().slice(0, 10)})` },
        })
        await tx.orgMember.create({
          data: { orgId: newOrg.id, userId: user.id, role: 'OWNER', status: 'ACTIVE' },
        })
        await tx.wallet.create({ data: { orgId: newOrg.id, balance: BigInt(0) } })
        await tx.subscription.create({
          data: {
            orgId: newOrg.id,
            planVersionId: await firstFreePlanVersion(tx),
            status: 'ACTIVE',
            periodEnd: addDays(new Date(), PERIOD_DAYS),
          },
        })

        // مشتری‌ها با نگاشت شناسه قدیم → جدید
        const customerMap = new Map<string, string>()
        for (const c of backup.customers) {
          const created = await tx.customer.create({
            data: {
              orgId: newOrg.id,
              name: c.name,
              phone: c.phone,
              email: c.email,
              note: c.note,
              createdAt: safeDate(c.createdAt) ?? new Date(),
            },
          })
          customerMap.set(c.id, created.id)
        }

        // فاکتورها + اقلام + پرداخت‌ها — شماره و وضعیت اصلی حفظ می‌شود
        for (const inv of backup.invoices) {
          const customerId = customerMap.get(inv.customerId)
          // فاکتور بدون مشتری معتبر از بازیابی حذف می‌شود (شمارش در پاسخ گزارش می‌شود)
          if (!customerId) continue
          importedInvoices++
          const created = await tx.invoice.create({
            data: {
              orgId: newOrg.id,
              customerId,
              number: inv.number,
              status: inv.status,
              subtotal: BigInt(Math.round(inv.subtotal)),
              taxRate: Math.round(inv.taxRate),
              taxAmount: BigInt(Math.round(inv.taxAmount)),
              total: BigInt(Math.round(inv.total)),
              issueDate: safeDate(inv.issueDate),
              dueDate: safeDate(inv.dueDate),
              paidAt: safeDate(inv.paidAt),
              moadianRef: inv.moadianRef,
              moadianStatus: inv.moadianStatus,
              moadianSentAt: safeDate(inv.moadianSentAt),
              createdAt: safeDate(inv.createdAt) ?? new Date(),
              createdById: user.id,
            },
          })
          for (const it of inv.items) {
            await tx.invoiceItem.create({
              data: {
                invoiceId: created.id,
                description: it.description,
                quantity: it.quantity,
                unitPrice: BigInt(Math.round(it.unitPrice)),
                discount: it.discount,
                unit: it.unit,
                total: BigInt(Math.round(it.total)),
              },
            })
            importedItems++
          }
          for (const p of inv.payments) {
            await tx.payment.create({
              data: {
                orgId: newOrg.id,
                invoiceId: created.id,
                method: p.method,
                amount: BigInt(Math.round(p.amount)),
                status: p.status,
                paidAt: safeDate(p.paidAt) ?? new Date(),
              },
            })
            importedPayments++
          }
        }

        for (const ex of backup.expenses) {
          await tx.expense.create({
            data: {
              orgId: newOrg.id,
              title: ex.title,
              category: ex.category,
              amount: BigInt(Math.round(ex.amount)),
              spentAt: safeDate(ex.spentAt) ?? new Date(),
              note: ex.note,
              createdById: user.id,
              createdAt: safeDate(ex.createdAt) ?? new Date(),
            },
          })
        }

        for (const ch of backup.cheques) {
          await tx.cheque.create({
            data: {
              orgId: newOrg.id,
              direction: ch.direction,
              partyName: ch.partyName,
              customerId: null,
              amount: BigInt(Math.round(ch.amount)),
              bankName: ch.bankName,
              chequeNo: ch.chequeNo,
              dueDate: safeDate(ch.dueDate) ?? new Date(),
              status: ch.status,
              note: ch.note,
              createdById: user.id,
              createdAt: safeDate(ch.createdAt) ?? new Date(),
              updatedAt: safeDate(ch.updatedAt) ?? new Date(),
            },
          })
        }

        return newOrg
      },
      { maxWait: 20_000, timeout: 60_000 },
    )

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'org.data_import',
      entity: 'organization',
      entityId: org.id,
      after: { customers: backup.customers.length, invoices: importedInvoices, items: importedItems, payments: importedPayments },
    })

    return jsonOk(
      {
        orgId: org.id,
        orgName: org.name,
        counts: {
          customers: backup.customers.length,
          invoices: importedInvoices,
          items: importedItems,
          payments: importedPayments,
          expenses: backup.expenses.length,
          cheques: backup.cheques.length,
        },
      },
      200,
    )
  })
}

// ارجاع به ارزان‌ترین نسخه پلن (رایگان seed) — بازیابی روی پلن رایگان شروع می‌شود
async function firstFreePlanVersion(tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]): Promise<string> {
  const planVersion = await tx.planVersion.findFirst({
    orderBy: { price: 'asc' },
    select: { id: true },
  })
  if (!planVersion) throw new ApiError('پلن پیش‌فرض یافت نشد — ابتدا seed را اجرا کنید', 500)
  return planVersion.id
}
