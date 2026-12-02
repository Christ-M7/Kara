import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'

/*
  لاگ ممیز — فقط خواندنی برای تمام نقش‌های ادمین (دلتا ۳.۰-۴)
  فیلترهای جدید: action (پیشوند دقیق مثل wallet.)، from/to (بازه ISO)
  پارامتر q همان‌طور که قبلاً بود روی contains اعمال می‌شود.
*/

// اعتبارسنجی تاریخ ISO — رشته نامعتبر خطای ساختاریافته می‌دهد نه فیلتر بی‌صدا
function parseDateParam(value: string, label: string): Date {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) {
    throw new ApiError(`پارامتر ${label} باید تاریخ معتبر ISO باشد`, 400, 'BAD_DATE')
  }
  return d
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE', 'SUPPORT', 'CONTENT', 'AUDITOR')
    const q = req.nextUrl.searchParams.get('q')?.trim()
    const action = req.nextUrl.searchParams.get('action')?.trim()
    const from = req.nextUrl.searchParams.get('from')
    const to = req.nextUrl.searchParams.get('to')
    const before = req.nextUrl.searchParams.get('before')

    const logs = await db.auditLog.findMany({
      where: {
        ...(q ? { action: { contains: q } } : {}),
        // فیلتر پیشوند اقدام — دقت بیشتر از contains آزاد
        ...(action ? { action: { startsWith: action } } : {}),
        ...(from ? { createdAt: { gte: parseDateParam(from, 'from') } } : {}),
        ...(to ? { createdAt: { lte: parseDateParam(to, 'to') } } : {}),
        ...(before ? { createdAt: { lt: new Date(before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        actor: { select: { phone: true, name: true, systemRole: true } },
        org: { select: { name: true } },
      },
    })
    return jsonOk({ logs })
  })
}
