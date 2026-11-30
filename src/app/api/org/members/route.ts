import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { assertCanInvite } from '@/lib/entitlements'
import { normalizePhone } from '@/lib/phone'
import { logAudit } from '@/lib/audit'

const INVITE_ROLES = ['ADMIN', 'ACCOUNTANT', 'OPERATOR', 'VIEWER']

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const members = await db.orgMember.findMany({
      where: { orgId: org.id, status: { in: ['ACTIVE', 'REMOVED'] } },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { id: true, phone: true, name: true, status: true } } },
    })
    return jsonOk({ members })
  })
}

// دعوت همکار با شماره موبایل — کاربر ناموجود به‌صورت INVITED ساخته می‌شود
export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, 'OWNER', 'ADMIN')
    const body = await readJson<{ phone?: string; name?: string; role?: string }>(req)
    const phone = normalizePhone(body.phone)
    if (!phone) throw new ApiError('شماره موبایل نامعتبر است', 400, 'BAD_PHONE')
    const role = body.role ?? 'OPERATOR'
    if (!INVITE_ROLES.includes(role)) throw new ApiError('نقش نامعتبر است', 400, 'BAD_ROLE')

    await assertCanInvite(org.id)

    let target = await db.user.findUnique({ where: { phone } })
    if (target?.status === 'DELETED') {
      throw new ApiError('این شماره قبلاً حساب حذف‌شده داشته است', 400, 'DELETED_USER')
    }
    if (!target) {
      target = await db.user.create({ data: { phone, name: body.name?.trim() || null, status: 'INVITED' } })
    }
    const already = await db.orgMember.findFirst({ where: { orgId: org.id, userId: target.id } })
    if (already) throw new ApiError('این کاربر قبلاً به سازمان دعوت شده است', 409, 'ALREADY_MEMBER')

    const member = await db.orgMember.create({
      data: { orgId: org.id, userId: target.id, role, invitedById: user.id },
      include: { user: { select: { id: true, phone: true, name: true, status: true } } },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'member.invite',
      entity: 'org_member',
      entityId: member.id,
      after: { phone, role, isNewUser: target.status === 'INVITED' },
    })

    return jsonOk({ member })
  })
}
