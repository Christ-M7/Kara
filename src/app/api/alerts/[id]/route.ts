import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { ALERT_TYPES, alertThresholdBounds, type AlertTypeKey } from '@/lib/alerts'

/*
  هشدارهای هوشمند (نسخه ۹.۰) — ویرایش (فعال/غیرفعال، آستانه) و حذف
  فقط OWNER/ADMIN؛ قاعده متعلق به سازمان دیگر هرگز دیده نمی‌شود (فیلتر orgId).
*/

const MANAGE_ROLES = ['OWNER', 'ADMIN']

type PatchBody = { active?: boolean; threshold?: number | string }

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...MANAGE_ROLES)
    const { id } = await ctx.params
    const rule = await db.smartAlert.findUnique({ where: { id } })
    if (!rule || rule.orgId !== org.id) {
      throw new ApiError('قاعده هشدار یافت نشد', 404)
    }
    const body = await readJson<PatchBody>(req)

    const data: { active?: boolean; threshold?: bigint; lastFiredAt?: Date | null } = {}
    if (body.active !== undefined) data.active = body.active === true
    if (body.threshold !== undefined) {
      const type = rule.type as AlertTypeKey
      const threshold = Number(body.threshold)
      const bounds = alertThresholdBounds(type)
      if (!ALERT_TYPES.includes(type) || !Number.isFinite(threshold) || threshold < bounds.min || threshold > bounds.max) {
        throw new ApiError('آستانه نامعتبر است', 400, 'BAD_THRESHOLD')
      }
      data.threshold = BigInt(Math.round(threshold))
      // تغییر آستانه → دوره خنک‌کاری صفر می‌شود تا آستانه جدید فوراً سنجیده شود
      data.lastFiredAt = null
    }
    if (Object.keys(data).length === 0) {
      throw new ApiError('هیچ تغییری ارسال نشده است', 400, 'EMPTY_PATCH')
    }
    const updated = await db.smartAlert.update({ where: { id }, data })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'alert.update',
      entity: 'smart_alert',
      entityId: rule.id,
      before: { type: rule.type, threshold: Number(rule.threshold), active: rule.active },
      after: { type: rule.type, threshold: Number(updated.threshold), active: updated.active },
    })

    return jsonOk({
      alert: {
        id: updated.id,
        type: updated.type,
        threshold: Number(updated.threshold),
        active: updated.active,
        lastFiredAt: updated.lastFiredAt,
        lastValue: updated.lastValue === null ? null : Number(updated.lastValue),
        createdAt: updated.createdAt,
      },
    })
  })
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...MANAGE_ROLES)
    const { id } = await ctx.params
    const rule = await db.smartAlert.findUnique({ where: { id } })
    if (!rule || rule.orgId !== org.id) {
      throw new ApiError('قاعده هشدار یافت نشد', 404)
    }
    await db.smartAlert.delete({ where: { id } })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'alert.delete',
      entity: 'smart_alert',
      entityId: rule.id,
      before: { type: rule.type, threshold: Number(rule.threshold), active: rule.active },
    })

    return jsonOk({ deleted: true })
  })
}
