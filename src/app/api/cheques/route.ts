import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

/*
  چک‌های دریافتی و پرداختنی — دلتا ۵.۰-۵
  فهرست + خلاصه نقدینگی (در دست، سررسید ۳۰ روز، برگشتی) + ثبت چک جدید.
  customerId اختیاری است — چک پرداختنی به تامین‌کننده بدون رکورد CRM هم ثبت می‌شود.
*/

const CREATE_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'OPERATOR']
const DIRECTIONS = ['RECEIVED', 'ISSUED'] as const

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const status = req.nextUrl.searchParams.get('status')
    const direction = req.nextUrl.searchParams.get('direction')

    const now = new Date()
    const in30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)

    const where = {
      orgId: org.id,
      ...(status && ['IN_HAND', 'CLEARED', 'BOUNCED', 'CANCELED'].includes(status) ? { status } : {}),
      ...(direction && (DIRECTIONS as readonly string[]).includes(direction) ? { direction } : {}),
    }

    const [cheques, inHandAgg, dueSoonAgg, bouncedAgg] = await Promise.all([
      db.cheque.findMany({
        where,
        orderBy: { dueDate: 'asc' },
        take: 500,
        include: { customer: { select: { id: true, name: true } } },
      }),
      db.cheque.aggregate({ where: { orgId: org.id, status: 'IN_HAND' }, _sum: { amount: true }, _count: { _all: true } }),
      db.cheque.aggregate({
        where: { orgId: org.id, status: 'IN_HAND', dueDate: { gte: now, lte: in30 } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      db.cheque.aggregate({ where: { orgId: org.id, status: 'BOUNCED' }, _sum: { amount: true }, _count: { _all: true } }),
    ])

    // خلاصه جهت‌دار: دریافتی در دست (منبع وصول) و پرداختنی در دست (تعهد پرداخت)
    const receivedInHand = await db.cheque.aggregate({
      where: { orgId: org.id, status: 'IN_HAND', direction: 'RECEIVED' },
      _sum: { amount: true },
      _count: { _all: true },
    })
    const issuedInHand = await db.cheque.aggregate({
      where: { orgId: org.id, status: 'IN_HAND', direction: 'ISSUED' },
      _sum: { amount: true },
      _count: { _all: true },
    })

    const summary = {
      inHandTotal: Number(inHandAgg._sum.amount ?? BigInt(0)),
      inHandCount: inHandAgg._count._all,
      receivedInHandTotal: Number(receivedInHand._sum.amount ?? BigInt(0)),
      receivedInHandCount: receivedInHand._count._all,
      issuedInHandTotal: Number(issuedInHand._sum.amount ?? BigInt(0)),
      issuedInHandCount: issuedInHand._count._all,
      dueIn30Total: Number(dueSoonAgg._sum.amount ?? BigInt(0)),
      dueIn30Count: dueSoonAgg._count._all,
      bouncedTotal: Number(bouncedAgg._sum.amount ?? BigInt(0)),
      bouncedCount: bouncedAgg._count._all,
    }

    return jsonOk({ cheques, summary })
  })
}

type CreateBody = {
  direction?: string
  partyName?: string
  customerId?: string | null
  amount?: number | string
  bankName?: string
  chequeNo?: string
  dueDate?: string
  note?: string
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...CREATE_ROLES)
    const body = await readJson<CreateBody>(req)

    const direction = String(body.direction ?? '')
    if (!(DIRECTIONS as readonly string[]).includes(direction)) {
      throw new ApiError('جهت چک باید RECEIVED (دریافتی) یا ISSUED (پرداختنی) باشد', 400, 'BAD_DIRECTION')
    }

    const partyName = (body.partyName ?? '').trim()
    if (!partyName || partyName.length > 120) {
      throw new ApiError('نام طرف حساب الزامی است (حداکثر ۱۲۰ نویسه)', 400, 'BAD_PARTY')
    }

    // مشتری اختیاری — اگر ارائه شد باید به همین سازمان تعلق داشته باشد
    let customerId: string | null = null
    if (body.customerId) {
      const customer = await db.customer.findUnique({ where: { id: body.customerId } })
      if (!customer || customer.orgId !== org.id || customer.deletedAt) {
        throw new ApiError('مشتری یافت نشد', 404)
      }
      customerId = customer.id
    }

    const amount = Number(body.amount)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 5e12) {
      throw new ApiError('مبلغ چک باید عددی بین ۱ تا ۵٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰ تومان باشد', 400, 'BAD_AMOUNT')
    }

    const bankName = (body.bankName ?? '').trim()
    if (!bankName || bankName.length > 80) throw new ApiError('نام بانک الزامی است (حداکثر ۸۰ نویسه)', 400, 'BAD_BANK')

    const chequeNo = (body.chequeNo ?? '').trim()
    if (!chequeNo || chequeNo.length > 40) throw new ApiError('شماره چک الزامی است (حداکثر ۴۰ نویسه)', 400, 'BAD_CHEQUE_NO')

    const dueDate = body.dueDate ? new Date(String(body.dueDate)) : null
    if (!dueDate || Number.isNaN(dueDate.getTime())) {
      throw new ApiError('تاریخ سررسید چک الزامی است', 400, 'BAD_DUE_DATE')
    }

    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null

    const cheque = await db.cheque.create({
      data: {
        orgId: org.id,
        direction,
        partyName,
        customerId,
        amount: BigInt(Math.round(amount)),
        bankName,
        chequeNo,
        dueDate,
        status: 'IN_HAND',
        note,
        createdById: user.id,
      },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'cheque.create',
      entity: 'cheque',
      entityId: cheque.id,
      after: { direction, partyName, amount: Math.round(amount), bankName, chequeNo, dueDate: dueDate.toISOString() },
    })

    return jsonOk({ cheque: { ...cheque, amount: Number(cheque.amount) } })
  })
}
