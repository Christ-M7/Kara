import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

const CRM_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const q = req.nextUrl.searchParams.get('q')?.trim()
    const customers = await db.customer.findMany({
      where: {
        orgId: org.id,
        deletedAt: null,
        ...(q ? { OR: [{ name: { contains: q } }, { phone: { contains: q } }] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    })
    return jsonOk({ customers })
  })
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...CRM_ROLES)
    const body = await readJson<{ name?: string; phone?: string; email?: string; note?: string }>(req)
    const name = body.name?.trim()
    if (!name || name.length < 1 || name.length > 80) {
      throw new ApiError('نام مشتری الزامی است (حداکثر ۸۰ نویسه)', 400, 'BAD_NAME')
    }
    const customer = await db.customer.create({
      data: {
        orgId: org.id,
        name,
        phone: body.phone?.trim() || null,
        email: body.email?.trim() || null,
        note: body.note?.trim() || null,
      },
    })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'customer.create',
      entity: 'customer',
      entityId: customer.id,
      after: { name, phone: customer.phone },
    })
    return jsonOk({ customer })
  })
}
