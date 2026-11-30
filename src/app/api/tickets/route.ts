import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext, requireUser } from '@/lib/auth'
import { logEvent } from '@/lib/audit'

// تیکت‌ها — scope=all فقط برای پشتیبانی/ادمین سیستم
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const scope = req.nextUrl.searchParams.get('scope')
    const status = req.nextUrl.searchParams.get('status')

    if (scope === 'all') {
      if (!['SUPERADMIN', 'SUPPORT'].includes(user.systemRole)) {
        throw new ApiError('دسترسی غیرمجاز است', 403, 'FORBIDDEN')
      }
      const tickets = await db.ticket.findMany({
        where: status && ['OPEN', 'ANSWERED', 'CLOSED'].includes(status) ? { status } : {},
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: {
          user: { select: { phone: true, name: true } },
          org: { select: { name: true } },
          _count: { select: { messages: true } },
        },
      })
      return jsonOk({ tickets, scope: 'all' })
    }

    const member = await db.orgMember.findFirst({
      where: { userId: user.id, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
    })
    const tickets = await db.ticket.findMany({
      where: { orgId: member?.orgId ?? null, userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        user: { select: { phone: true, name: true } },
        org: { select: { name: true } },
        _count: { select: { messages: true } },
      },
    })
    return jsonOk({ tickets, scope: 'org' })
  })
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const body = await readJson<{ subject?: string; body?: string; priority?: string }>(req)
    const subject = body.subject?.trim()
    const text = body.body?.trim()
    if (!subject || subject.length < 3 || subject.length > 120) {
      throw new ApiError('موضوع باید بین ۳ تا ۱۲۰ نویسه باشد', 400, 'BAD_SUBJECT')
    }
    if (!text || text.length < 3 || text.length > 4000) {
      throw new ApiError('متن تیکت باید بین ۳ تا ۴۰۰۰ نویسه باشد', 400, 'BAD_BODY')
    }
    const priority = ['LOW', 'NORMAL', 'HIGH'].includes(body.priority ?? '') ? body.priority! : 'NORMAL'

    const member = await db.orgMember.findFirst({
      where: { userId: user.id, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
    })

    const ticket = await db.ticket.create({
      data: {
        orgId: member?.orgId ?? null,
        userId: user.id,
        subject,
        priority,
        messages: { create: { authorId: user.id, authorSide: 'USER', body: text } },
      },
    })

    await logEvent('ticket_created', member?.orgId ?? null, user.id, { ticketId: ticket.id, priority })
    return jsonOk({ ticket })
  })
}
