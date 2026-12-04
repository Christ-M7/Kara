import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

/*
  ابطال همه نشست‌های دیگر کاربر (دلتا ۴.۰-۴) — نشست جاری دست‌نخورده می‌ماند.
  برای سناریوی «رمزم لو رفته، همه‌جا خارج شو».
*/
export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const result = await db.session.updateMany({
      where: { userId: user.id, revokedAt: null, ...(user.sid ? { id: { not: user.sid } } : {}) },
      data: { revokedAt: new Date() },
    })
    await logAudit({
      actorId: user.id,
      action: 'session.revoke_all',
      entity: 'session',
      entityId: null,
      after: { revokedCount: result.count, keptCurrent: user.sid ?? null },
    })
    return jsonOk({ revokedCount: result.count })
  })
}
