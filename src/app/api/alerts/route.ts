import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { ALERT_TYPES, ALERT_UNIT, alertThresholdBounds, type AlertTypeKey } from '@/lib/alerts'

/*
  هشدارهای هوشمند (نسخه ۹.۰) — فهرست + ساخت قاعده جدید
  خواندن: همه اعضای سازمان؛ تغییر: فقط OWNER/ADMIN (قاعده تنظیمات سطح سازمان است)
  سقف: حداکثر ۲۰ قاعده به‌ازای هر سازمان؛ آستانه در بازه منطقی هر نوع اعتبارسنجی می‌شود.
*/

const MANAGE_ROLES = ['OWNER', 'ADMIN']
const MAX_RULES = 20

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const rows = await db.smartAlert.findMany({
      where: { orgId: org.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    })
    const alerts = rows.map((r) => ({
      id: r.id,
      type: r.type,
      threshold: Number(r.threshold),
      active: r.active,
      lastFiredAt: r.lastFiredAt,
      lastValue: r.lastValue === null ? null : Number(r.lastValue),
      createdAt: r.createdAt,
    }))
    return jsonOk({ alerts })
  })
}

type CreateBody = { type?: string; threshold?: number | string; active?: boolean }

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...MANAGE_ROLES)
    const body = await readJson<CreateBody>(req)

    const type = String(body.type ?? '') as AlertTypeKey
    if (!ALERT_TYPES.includes(type)) {
      throw new ApiError('نوع هشدار نامعتبر است', 400, 'BAD_TYPE')
    }
    const threshold = Number(body.threshold)
    const bounds = alertThresholdBounds(type)
    if (!Number.isFinite(threshold) || threshold < bounds.min || threshold > bounds.max) {
      throw new ApiError(
        ALERT_UNIT[type] === 'percent'
          ? 'آستانه درصدی باید بین ۱ تا ۹۵ باشد'
          : ALERT_UNIT[type] === 'count'
            ? `آستانه باید عددی بین ${bounds.min.toLocaleString('fa-IR')} تا ${bounds.max.toLocaleString('fa-IR')} باشد`
            : 'آستانه مبلغی نامعتبر است',
        400,
        'BAD_THRESHOLD',
      )
    }

    const count = await db.smartAlert.count({ where: { orgId: org.id } })
    if (count >= MAX_RULES) {
      throw new ApiError(`حداکثر ${MAX_RULES} قاعده هشدار مجاز است`, 400, 'TOO_MANY_RULES')
    }

    // قاعده تکراری همان نوع + همان آستانه → 409
    const dup = await db.smartAlert.findFirst({ where: { orgId: org.id, type, threshold: BigInt(Math.round(threshold)) } })
    if (dup) {
      throw new ApiError('قاعده‌ای با همین نوع و آستانه از قبل وجود دارد', 409, 'DUPLICATE_RULE')
    }

    const rule = await db.smartAlert.create({
      data: {
        orgId: org.id,
        type,
        threshold: BigInt(Math.round(threshold)),
        active: body.active !== false,
        createdById: user.id,
      },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'alert.create',
      entity: 'smart_alert',
      entityId: rule.id,
      after: { type, threshold: Math.round(threshold), active: rule.active },
    })

    return jsonOk({
      alert: {
        id: rule.id,
        type: rule.type,
        threshold: Number(rule.threshold),
        active: rule.active,
        lastFiredAt: rule.lastFiredAt,
        lastValue: null,
        createdAt: rule.createdAt,
      },
    })
  })
}
