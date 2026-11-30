import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser } from '@/lib/auth'
import { ensureWallet } from '@/lib/wallet'
import { addDays } from '@/lib/subscription'
import { PERIOD_DAYS } from '@/lib/config'
import { logAudit, logEvent } from '@/lib/audit'

// ایجاد سازمان در جریان ثبت‌نام — کاربر تازه‌وارد
export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const { name } = await readJson<{ name?: string }>(req)
    const trimmed = name?.trim() ?? ''
    if (trimmed.length < 2 || trimmed.length > 60) {
      throw new ApiError('نام سازمان باید بین ۲ تا ۶۰ نویسه باشد', 400, 'BAD_NAME')
    }

    const existing = await db.orgMember.findFirst({ where: { userId: user.id, status: 'ACTIVE' } })
    if (existing) throw new ApiError('شما قبلاً عضو یک سازمان هستید', 409, 'ALREADY_MEMBER')

    const freePlan = await db.plan.findUnique({
      where: { code: 'free' },
      include: { versions: { orderBy: { effectiveFrom: 'desc' }, take: 1 } },
    })
    const version = freePlan?.versions[0]
    if (!version) throw new ApiError('پلن پایه پیکربندی نشده است', 500)

    const org = await db.$transaction(
      async (tx) => {
        const created = await tx.organization.create({ data: { name: trimmed } })
        await tx.orgMember.create({
          data: { orgId: created.id, userId: user.id, role: 'OWNER' },
        })
        await ensureWallet(tx, created.id)
        await tx.subscription.create({
          data: {
            orgId: created.id,
            planVersionId: version.id,
            status: 'ACTIVE',
            periodStart: new Date(),
            periodEnd: addDays(new Date(), PERIOD_DAYS),
          },
        })
        return created
      },
      { maxWait: 20_000, timeout: 20_000 },
    )

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'org.create',
      entity: 'organization',
      entityId: org.id,
      after: { name: trimmed, plan: 'free' },
    })
    await logEvent('org_created', org.id, user.id, { name: trimmed })

    return jsonOk({ orgId: org.id })
  })
}
