import { type NextRequest } from 'next/server'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logEvent } from '@/lib/audit'
import { buildDigest } from '@/lib/digest'

/*
  خلاصه هفتگی هوشمند (نسخه ۱۲.۰) — GET /api/dashboard/digest
  نسخهٔ ۱۵.۰: منطق به src/lib/digest.ts منتقل شد تا زمان‌بند هم اعلان
  دورهای «WEEKLY_DIGEST» بسازد — این مسیر فقط API را می‌پوشاند.
*/

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const digest = await buildDigest({ id: org.id, name: org.name })
    void logEvent('digest_viewed', org.id)
    return jsonOk({ ...digest, generatedAt: new Date().toISOString() })
  })
}
