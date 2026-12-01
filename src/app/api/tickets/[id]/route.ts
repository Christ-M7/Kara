import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser } from '@/lib/auth'
import { notifyOrgMembers, notifyUser } from '@/lib/notify'

async function loadTicketWithGuard(req: NextRequest, id: string) {
  const user = await requireUser(req)
  const ticket = await db.ticket.findUnique({
    where: { id },
    include: {
      messages: { orderBy: { createdAt: 'asc' }, include: { author: { select: { phone: true, name: true } } } },
      user: { select: { id: true, phone: true } },
      org: { select: { id: true, name: true } },
    },
  })
  if (!ticket) throw new ApiError('تیکت یافت نشد', 404)
  const isAdminSide = ['SUPERADMIN', 'SUPPORT'].includes(user.systemRole)
  if (!isAdminSide) {
    const member = await db.orgMember.findFirst({
      where: { userId: user.id, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
    })
    const inOrg = ticket.orgId && member?.orgId === ticket.orgId
    if (!inOrg && ticket.userId !== user.id) throw new ApiError('دسترسی غیرمجاز است', 403, 'FORBIDDEN')
  }
  return { ticket, user, isAdminSide }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { ticket, isAdminSide } = await loadTicketWithGuard(req, id)
    return jsonOk({ ticket, isAdminSide })
  })
}

// افزودن پیام — پاسخ ادمین وضعیت را ANSWERED و پیام کاربر را OPEN می‌کند
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { ticket, user, isAdminSide } = await loadTicketWithGuard(req, id)
    const { body } = await readJson<{ body?: string }>(req)
    const text = body?.trim()
    if (!text || text.length < 1 || text.length > 4000) {
      throw new ApiError('متن پیام الزامی است (حداکثر ۴۰۰۰ نویسه)', 400, 'BAD_BODY')
    }
    if (ticket.status === 'CLOSED') throw new ApiError('این تیکت بسته شده است', 409, 'TICKET_CLOSED')

    const message = await db.ticketMessage.create({
      data: { ticketId: ticket.id, authorId: user.id, authorSide: isAdminSide ? 'ADMIN' : 'USER', body: text },
    })
    await db.ticket.update({
      where: { id: ticket.id },
      data: { status: isAdminSide ? 'ANSWERED' : 'OPEN' },
    })

    // اعلان پاسخ تیکت به طرف مقابل
    if (isAdminSide) {
      await notifyUser(
        ticket.userId,
        'TICKET_REPLY',
        `پاسخ پشتیبانی به «${ticket.subject}»`,
        text.slice(0, 120),
      )
    } else if (ticket.orgId) {
      await notifyOrgMembers(
        ticket.orgId,
        'TICKET_REPLY',
        `پیام جدید در تیکت «${ticket.subject}»`,
        text.slice(0, 120),
      )
    }

    return jsonOk({ message })
  })
}

// بستن تیکت — توسط هر یک از طرفین
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { ticket } = await loadTicketWithGuard(req, id)
    const updated = await db.ticket.update({ where: { id: ticket.id }, data: { status: 'CLOSED' } })
    return jsonOk({ ticket: updated })
  })
}
