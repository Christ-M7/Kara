import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { MONTH_KEY_RE } from '@/lib/jalali'
import { EXPENSE_CATEGORIES } from '@/lib/expense'

// هزینه‌های جاری سازمان — دلتا ۵.۰-۴ (مبنای گزارش سود و زیان)

const CREATE_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'OPERATOR']

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const category = req.nextUrl.searchParams.get('category')
    const month = req.nextUrl.searchParams.get('month')

    // فیلتر ماه: کلید YYYY-MM — پنجره [اول ماه، اول ماه بعد)
    let spentAtFilter: { gte?: Date; lt?: Date } | undefined
    if (month) {
      if (!MONTH_KEY_RE.test(month)) throw new ApiError('پارامتر ماه نامعتبر است؛ قالب صحیح YYYY-MM', 400, 'BAD_MONTH')
      const [y, m] = month.split('-').map(Number)
      spentAtFilter = { gte: new Date(Date.UTC(y, m - 1, 1)), lt: new Date(Date.UTC(y, m, 1)) }
    }

    const expenses = await db.expense.findMany({
      where: {
        orgId: org.id,
        ...(category && (EXPENSE_CATEGORIES as readonly string[]).includes(category) ? { category } : {}),
        ...(spentAtFilter ? { spentAt: spentAtFilter } : {}),
      },
      orderBy: { spentAt: 'desc' },
      take: 500,
    })

    // خلاصه کل حداکثر ۵۰۰ ردیف اخیر — برای کارت جمع
    const totalSum = expenses.reduce((sum, e) => sum + Number(e.amount), 0)
    return jsonOk({ expenses, totalSum, count: expenses.length })
  })
}

type CreateBody = {
  title?: string
  category?: string
  amount?: number | string
  spentAt?: string
  note?: string
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...CREATE_ROLES)
    const body = await readJson<CreateBody>(req)

    const title = (body.title ?? '').trim()
    if (!title || title.length > 150) throw new ApiError('عنوان هزینه الزامی است (حداکثر ۱۵۰ نویسه)', 400, 'BAD_TITLE')

    const category = String(body.category ?? 'OTHER')
    if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) {
      throw new ApiError('دسته هزینه نامعتبر است', 400, 'BAD_CATEGORY')
    }

    const amount = Number(body.amount)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 5e12) {
      throw new ApiError('مبلغ هزینه باید عددی بین ۱ تا ۵٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰ تومان باشد', 400, 'BAD_AMOUNT')
    }

    // تاریخ هزینه — پیش‌فرض اکنون؛ فیلد آینده/گذشته مجاز (ثبت دیرهنگام رایج است)
    let spentAt = new Date()
    if (body.spentAt) {
      spentAt = new Date(String(body.spentAt))
      if (Number.isNaN(spentAt.getTime())) throw new ApiError('تاریخ هزینه نامعتبر است', 400, 'BAD_DATE')
    }

    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null

    const expense = await db.expense.create({
      data: { orgId: org.id, title, category, amount: BigInt(Math.round(amount)), spentAt, note, createdById: user.id },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'expense.create',
      entity: 'expense',
      entityId: expense.id,
      after: { title, category, amount: Math.round(amount), spentAt: spentAt.toISOString() },
    })

    return jsonOk({ expense: { ...expense, amount: Number(expense.amount) } })
  })
}
