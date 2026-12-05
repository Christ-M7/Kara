import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

/*
  تغییر وضعیت چک + ویرایش + حذف — دلتا ۵.۰-۵
  ماشین وضعیت سخت‌گیرانه: IN_HAND → CLEARED | BOUNCED | CANCELED
  وضعیت‌های نهایی (CLEARED/BOUNCED/CANCELED) برگشت‌ناپذیرند —
  اصلاح چک تسویه‌شده یا برگشتی از مسیر حذف+ثبت مجدد با رد ممیز انجام می‌شود.
  ویرایش فیلدها فقط در وضعیت IN_HAND مجاز است.
*/

const EDIT_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'OPERATOR']
const TRANSITION_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'OPERATOR']
const DELETE_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT']

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  IN_HAND: ['CLEARED', 'BOUNCED', 'CANCELED'],
  CLEARED: [],
  BOUNCED: [],
  CANCELED: [],
}

async function loadOwned(orgId: string, id: string) {
  const cheque = await db.cheque.findUnique({ where: { id } })
  if (!cheque || cheque.orgId !== orgId) throw new ApiError('چک یافت نشد', 404)
  return cheque
}

// PATCH: یا تغییر وضعیت (status) یا ویرایش فیلدها — هر دو در یک درخواست مجاز نیست
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...TRANSITION_ROLES)
    const cheque = await loadOwned(org.id, id)
    const body = await readJson<{ status?: string; partyName?: string; bankName?: string; chequeNo?: string; dueDate?: string; note?: string | null }>(req)

    // ۱) تغییر وضعیت
    if (body.status !== undefined) {
      const next = String(body.status)
      const allowed = ALLOWED_TRANSITIONS[cheque.status] ?? []
      if (!allowed.includes(next)) {
        throw new ApiError(`تغییر وضعیت از «${cheque.status}» به «${next}» مجاز نیست`, 409, 'BAD_TRANSITION')
      }
      const updated = await db.cheque.update({ where: { id }, data: { status: next } })
      await logAudit({
        actorId: user.id,
        orgId: org.id,
        action: 'cheque.status',
        entity: 'cheque',
        entityId: id,
        before: { status: cheque.status },
        after: { status: next, amount: Number(cheque.amount), partyName: cheque.partyName },
      })
      return jsonOk({ cheque: { ...updated, amount: Number(updated.amount) } })
    }

    // ۲) ویرایش فیلدها — فقط وقتی چک در وضعیت در دست است
    if (cheque.status !== 'IN_HAND') {
      throw new ApiError('فقط چک‌های در وضعیت «در دست» قابل ویرایش هستند', 409, 'NOT_EDITABLE')
    }

    const data: { partyName?: string; bankName?: string; chequeNo?: string; dueDate?: Date; note?: string | null } = {}
    if (body.partyName !== undefined) {
      const partyName = String(body.partyName).trim()
      if (!partyName || partyName.length > 120) throw new ApiError('نام طرف حساب نامعتبر است', 400, 'BAD_PARTY')
      data.partyName = partyName
    }
    if (body.bankName !== undefined) {
      const bankName = String(body.bankName).trim()
      if (!bankName || bankName.length > 80) throw new ApiError('نام بانک نامعتبر است', 400, 'BAD_BANK')
      data.bankName = bankName
    }
    if (body.chequeNo !== undefined) {
      const chequeNo = String(body.chequeNo).trim()
      if (!chequeNo || chequeNo.length > 40) throw new ApiError('شماره چک نامعتبر است', 400, 'BAD_CHEQUE_NO')
      data.chequeNo = chequeNo
    }
    if (body.dueDate !== undefined) {
      const dueDate = new Date(String(body.dueDate))
      if (Number.isNaN(dueDate.getTime())) throw new ApiError('تاریخ سررسید نامعتبر است', 400, 'BAD_DUE_DATE')
      data.dueDate = dueDate
    }
    if (body.note !== undefined) {
      data.note = body.note === null ? null : String(body.note).trim().slice(0, 500) || null
    }

    const updated = await db.cheque.update({ where: { id }, data })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'cheque.update',
      entity: 'cheque',
      entityId: id,
      before: { partyName: cheque.partyName, bankName: cheque.bankName, chequeNo: cheque.chequeNo },
      after: { partyName: updated.partyName, bankName: updated.bankName, chequeNo: updated.chequeNo },
    })
    return jsonOk({ cheque: { ...updated, amount: Number(updated.amount) } })
  })
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...DELETE_ROLES)
    const cheque = await loadOwned(org.id, id)
    if (cheque.status !== 'IN_HAND') {
      throw new ApiError('فقط چک‌های «در دست» قابل حذف هستند؛ برای وضعیت‌های نهایی رکورد ممیز بماند', 409, 'NOT_DELETABLE')
    }
    await db.cheque.delete({ where: { id } })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'cheque.delete',
      entity: 'cheque',
      entityId: id,
      before: { partyName: cheque.partyName, amount: Number(cheque.amount), chequeNo: cheque.chequeNo },
    })
    return jsonOk({ ok: true })
  })
}
