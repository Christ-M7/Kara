import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit, logEvent } from '@/lib/audit'

/*
  یادآوری پرداخت فاکتور (دلتا ۳.۵-۴) — برای فاکتور صادرشده/ارسال‌شده پرداخت‌نشده.
  هر فاکتور حداکثر یک یادآوری در ۲۴ ساعت (کنترل روی لاگ ممیز)؛ رویداد یادآوری
  در Event ثبت می‌شود و در نسخه عملیاتی با همان رخداد صف پیامک مشتری پر می‌شود.
*/
const INVOICE_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']
const REMIND_WINDOW_MS = 24 * 60 * 60 * 1000

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...INVOICE_ROLES)

    const invoice = await db.invoice.findUnique({ where: { id }, select: { id: true, orgId: true, status: true, number: true } })
    if (!invoice || invoice.orgId !== org.id) throw new ApiError('فاکتور یافت نشد', 404)
    if (invoice.status !== 'ISSUED' && invoice.status !== 'SENT') {
      throw new ApiError('یادآوری فقط برای فاکتور صادرشده یا ارسال‌شده مجاز است', 400, 'BAD_STATUS')
    }

    // کنترل نرخ روی لاگ ممیز — آخرین یادآوری این فاکتور در ۲۴ ساعت اخیر
    const dayAgo = new Date(Date.now() - REMIND_WINDOW_MS)
    const recent = await db.auditLog.findFirst({
      where: { action: 'invoice.remind', entityId: invoice.id, createdAt: { gte: dayAgo } },
      select: { id: true },
    })
    if (recent) {
      throw new ApiError('برای این فاکتور در ۲۴ ساعت اخیر یادآوری ثبت شده است', 400, 'ALREADY_REMINDED')
    }

    await Promise.all([
      logEvent('invoice_reminder', org.id, user.id, { invoiceId: invoice.id, number: invoice.number }),
      logAudit({
        actorId: user.id,
        orgId: org.id,
        action: 'invoice.remind',
        entity: 'invoice',
        entityId: invoice.id,
        after: { status: invoice.status, number: invoice.number },
      }),
    ])

    return jsonOk({ remindedAt: new Date().toISOString() })
  })
}
