import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { EXPENSE_CATEGORIES } from '@/lib/expense'

/*
  ویرایش/حذف هزینه — دلتا ۵.۰-۴
  ویرایش: نقش‌های اپراتور به بالا (همسو با ساخت)؛ حذف: فقط مالک/مدیر/حسابدار
  (حذف رکورد مالی حساس‌تر از ثبت است — سخت‌گیری آگاهانه).
*/

const EDIT_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'OPERATOR']
const DELETE_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT']

async function loadOwned(orgId: string, id: string) {
  const expense = await db.expense.findUnique({ where: { id } })
  if (!expense || expense.orgId !== orgId) throw new ApiError('هزینه یافت نشد', 404)
  return expense
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...EDIT_ROLES)
    const expense = await loadOwned(org.id, id)
    const body = await readJson<{ title?: string; category?: string; amount?: number | string; spentAt?: string; note?: string | null }>(req)

    const data: { title?: string; category?: string; amount?: bigint; spentAt?: Date; note?: string | null } = {}

    if (body.title !== undefined) {
      const title = String(body.title).trim()
      if (!title || title.length > 150) throw new ApiError('عنوان هزینه نامعتبر است', 400, 'BAD_TITLE')
      data.title = title
    }
    if (body.category !== undefined) {
      const category = String(body.category)
      if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) {
        throw new ApiError('دسته هزینه نامعتبر است', 400, 'BAD_CATEGORY')
      }
      data.category = category
    }
    if (body.amount !== undefined) {
      const amount = Number(body.amount)
      if (!Number.isFinite(amount) || amount <= 0 || amount > 5e12) {
        throw new ApiError('مبلغ هزینه نامعتبر است', 400, 'BAD_AMOUNT')
      }
      data.amount = BigInt(Math.round(amount))
    }
    if (body.spentAt !== undefined) {
      const spentAt = new Date(String(body.spentAt))
      if (Number.isNaN(spentAt.getTime())) throw new ApiError('تاریخ هزینه نامعتبر است', 400, 'BAD_DATE')
      data.spentAt = spentAt
    }
    if (body.note !== undefined) {
      data.note = body.note === null ? null : String(body.note).trim().slice(0, 500) || null
    }

    const updated = await db.expense.update({ where: { id }, data })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'expense.update',
      entity: 'expense',
      entityId: id,
      before: { amount: Number(expense.amount), category: expense.category, title: expense.title },
      after: { amount: Number(updated.amount), category: updated.category, title: updated.title },
    })
    return jsonOk({ expense: { ...updated, amount: Number(updated.amount) } })
  })
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...DELETE_ROLES)
    const expense = await loadOwned(org.id, id)
    await db.expense.delete({ where: { id } })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'expense.delete',
      entity: 'expense',
      entityId: id,
      before: { title: expense.title, category: expense.category, amount: Number(expense.amount) },
    })
    return jsonOk({ ok: true })
  })
}
