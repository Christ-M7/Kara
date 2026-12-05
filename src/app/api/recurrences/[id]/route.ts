import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { nextRunFor, validateSchedule } from '@/lib/recurrence'

// مدیریت برنامه تکراری — توقف/ادامه، ویرایش برنامه و حذف (دلتا ۵.۰-۱)
const MANAGE_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'OPERATOR']

async function loadOwned(orgId: string, id: string) {
  const recurrence = await db.recurrence.findUnique({ where: { id } })
  if (!recurrence || recurrence.orgId !== orgId) throw new ApiError('برنامه تکراری یافت نشد', 404)
  return recurrence
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...MANAGE_ROLES)
    const recurrence = await loadOwned(org.id, id)
    const body = await readJson<{ paused?: boolean; title?: string; frequency?: string; dayKey?: number | string; autoIssue?: boolean; endDate?: string | null }>(req)

    const data: {
      paused?: boolean
      title?: string
      frequency?: string
      dayKey?: number
      autoIssue?: boolean
      endDate?: Date | null
      nextRunAt?: Date
    } = {}

    if (body.paused !== undefined) data.paused = Boolean(body.paused)

    if (body.title !== undefined) {
      const title = String(body.title).trim()
      if (!title || title.length > 120) throw new ApiError('عنوان برنامه نامعتبر است', 400, 'BAD_TITLE')
      data.title = title
    }

    // تغییر برنامه زمانی → محاسبه مجدد سررسید بعدی از اکنون
    if (body.frequency !== undefined || body.dayKey !== undefined) {
      const frequency = String(body.frequency ?? recurrence.frequency)
      const dayKey = Number(body.dayKey ?? recurrence.dayKey)
      validateSchedule(frequency, dayKey)
      const next = nextRunFor(frequency, dayKey, new Date(), body.endDate === null ? null : recurrence.endDate)
      if (!next) throw new ApiError('سررسید بعدی با پایان دوره در تضاد است', 400, 'BAD_DATE')
      data.frequency = frequency
      data.dayKey = dayKey
      data.nextRunAt = next
    }

    if (body.autoIssue !== undefined) data.autoIssue = Boolean(body.autoIssue)

    if (body.endDate !== undefined) {
      if (body.endDate === null) {
        data.endDate = null
      } else {
        const end = new Date(String(body.endDate))
        if (Number.isNaN(end.getTime())) throw new ApiError('تاریخ پایان نامعتبر است', 400, 'BAD_DATE')
        data.endDate = end
      }
    }

    const updated = await db.recurrence.update({ where: { id }, data })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'recurrence.update',
      entity: 'recurrence',
      entityId: id,
      before: { paused: recurrence.paused, frequency: recurrence.frequency, dayKey: recurrence.dayKey, autoIssue: recurrence.autoIssue },
      after: { paused: updated.paused, frequency: updated.frequency, dayKey: updated.dayKey, autoIssue: updated.autoIssue },
    })
    return jsonOk({ recurrence: updated })
  })
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...MANAGE_ROLES)
    const recurrence = await loadOwned(org.id, id)
    await db.recurrence.delete({ where: { id } })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'recurrence.delete',
      entity: 'recurrence',
      entityId: id,
      before: { title: recurrence.title, runCount: recurrence.runCount },
    })
    return jsonOk({ ok: true })
  })
}
