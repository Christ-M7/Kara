import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

// نرخ مالیات بر ارزش افزوده — مدیریت فقط توسط ابرادمین (دلتا ۲.۱-۱)
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE', 'AUDITOR')
    const rates = await db.taxRate.findMany({ orderBy: { effectiveFrom: 'desc' }, take: 50 })
    return jsonOk({ rates })
  })
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN')
    const { rate } = await readJson<{ rate?: number }>(req)
    if (!Number.isInteger(rate) || (rate as number) < 0 || (rate as number) > 100) {
      throw new ApiError('نرخ باید عدد صحیح بین ۰ تا ۱۰۰ درصد باشد', 400, 'BAD_RATE')
    }
    const created = await db.taxRate.create({
      data: { rate: rate as number, effectiveFrom: new Date(), createdById: user.id },
    })
    await logAudit({
      actorId: user.id,
      action: 'admin.taxrate.create',
      entity: 'tax_rate',
      entityId: created.id,
      after: { rate, effectiveFrom: created.effectiveFrom.toISOString() },
    })
    return jsonOk({ rate: created })
  })
}
