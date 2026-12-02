import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'

/*
  خروجی CSV لاگ ممیز (دلتا ۳.۰-۴)
  همان فیلترهای GET اصلی؛ خروجی CSV با BOM برای سازگاری کامل اکسل فارسی.
  حداکثر ۵۰۰۰ ردیف در هر خروجی — برای عملیات بزرگ‌تر صفحه‌بندی سمت کلاینت لازم است.
*/

const ADMIN_ROLES = ['SUPERADMIN', 'FINANCE', 'SUPPORT', 'CONTENT', 'AUDITOR'] as const

// گری‌ز از کاما/گیومه/خط جدید در مقادیر CSV
function csvCell(value: string | null | undefined): string {
  const s = (value ?? '').replace(/"/g, '""').replace(/[\r\n]+/g, ' ')
  return /[",;]/.test(s) ? `"${s}"` : s
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, ...ADMIN_ROLES)

    const q = req.nextUrl.searchParams.get('q')?.trim()
    const action = req.nextUrl.searchParams.get('action')?.trim()
    const from = req.nextUrl.searchParams.get('from')
    const to = req.nextUrl.searchParams.get('to')

    if (from) {
      const d = new Date(from)
      if (Number.isNaN(d.getTime())) throw new ApiError('پارامتر from باید تاریخ معتبر ISO باشد', 400, 'BAD_DATE')
    }
    if (to) {
      const d = new Date(to)
      if (Number.isNaN(d.getTime())) throw new ApiError('پارامتر to باید تاریخ معتبر ISO باشد', 400, 'BAD_DATE')
    }

    const logs = await db.auditLog.findMany({
      where: {
        ...(q ? { action: { contains: q } } : {}),
        ...(action ? { action: { startsWith: action } } : {}),
        ...(from ? { createdAt: { gte: new Date(from) } } : {}),
        ...(to ? { createdAt: { lte: new Date(to) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 5000,
      include: {
        actor: { select: { phone: true, name: true, systemRole: true } },
        org: { select: { name: true } },
      },
    })

    // BOM برای اکسل + هدر فارسی
    const rows: string[] = [
      '\uFEFFزمان (ISO),اقدام,موجودیت,شناسه موجودیت,عامل (شماره),نقش سامانه,سازمان,جزئیات',
      ...logs.map((log) => {
        const details = (log.after ?? log.before ?? '').slice(0, 300)
        return [
          log.createdAt.toISOString(),
          csvCell(log.action),
          csvCell(log.entity),
          csvCell(log.entityId),
          csvCell(log.actor?.phone ?? ''),
          csvCell(log.actor?.systemRole ?? ''),
          csvCell(log.org?.name ?? ''),
          csvCell(details),
        ].join(',')
      }),
    ]

    const csv = rows.join('\r\n')
    const stamp = new Date().toISOString().slice(0, 10)
    return new Response(csv, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="kara-audit-${stamp}.csv"`,
        'cache-control': 'no-store',
      },
    })
  })
}
