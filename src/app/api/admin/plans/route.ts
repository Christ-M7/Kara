import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'

// فهرست پلن‌ها با تمام نسخه‌های قیمت — فقط خواندنی
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE', 'CONTENT', 'AUDITOR')
    const plans = await db.plan.findMany({
      include: {
        versions: {
          orderBy: { effectiveFrom: 'desc' },
          include: { features: true, _count: { select: { subscriptions: true } } },
        },
      },
      orderBy: { code: 'asc' },
    })
    return jsonOk({ plans })
  })
}
