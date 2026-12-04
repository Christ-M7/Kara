import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk } from '@/lib/api'
import { requireUser } from '@/lib/auth'

/*
  فهرست نشست‌های فعال کاربر (دلتا ۴.۰-۴) — برای مدیر دستگاه‌ها در تنظیمات.
  فقط نشست‌های زنده (بدون ابطال و منقضی)؛ نشست جاری با current=true مشخص می‌شود.
*/
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    const sessions = await db.session.findMany({
      where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, userAgent: true, createdAt: true, rotatedAt: true, expiresAt: true },
    })
    return jsonOk({
      sessions: sessions.map((s) => ({
        id: s.id,
        current: s.id === user.sid,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        rotatedAt: s.rotatedAt,
        expiresAt: s.expiresAt,
      })),
    })
  })
}
