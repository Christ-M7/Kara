import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org } = await requireOrgContext(req)
    const invoice = await db.invoice.findUnique({
      where: { id },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        items: true,
        payments: { orderBy: { paidAt: 'desc' } },
        payLinks: { where: { revokedAt: null }, select: { id: true } },
      },
    })
    if (!invoice || invoice.orgId !== org.id) throw new ApiError('فاکتور یافت نشد', 404)
    // دلتا ۴.۰-۳: پرچم لینک پرداخت فعال برای UI ابطال
    const { payLinks, ...rest } = invoice
    return jsonOk({ invoice: { ...rest, hasActivePayLink: payLinks.length > 0 } })
  })
}
