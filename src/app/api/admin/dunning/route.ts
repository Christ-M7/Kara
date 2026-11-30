import { type NextRequest } from 'next/server'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'
import { runDunning } from '@/lib/subscription'

// اجرای دستی چک دوره‌ای dunning — در عملیات: cron شبانه
// ACTIVE منقضی → تمدید خودکار از کیف پول → شکست: مهلت ۷ روزه → تعلیق
export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE')
    const result = await runDunning(user.id)
    return jsonOk({ result })
  })
}
