import { type NextRequest } from 'next/server'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'
import { listBackups, runHotBackup, backupHealthSnapshot, resolveMainDbFile, backupDirOf } from '@/lib/dbbackup'

/*
  فاز P5 (نسخهٔ ۴۹.۰) — API عملیاتی پشتیبان‌گیری (فقط نقش‌های سیستمی مجاز)
   GET  /api/admin/backup — فهرست پشتیبان‌های موجود + آخرین وضعیت
   POST /api/admin/backup — گرفتن پشتیبان گرم فوری (checkpoint + VACUUM INTO + quick_check + گردش)
  گارد: GET برای SUPERADMIN/AUDITOR/FINANCE (خواندنی)؛ POST فقط SUPERADMIN —
  پشتیبان‌گیری نوشتاری سنگین است و هر ادمینِ سازمانی حق تحمیل بار سراسری ندارد.
  هر پشتیبان موفق در ممیزی زنجیره‌دار ثبت می‌شود (actorId = فراخوان).
*/

export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'AUDITOR', 'FINANCE')
    const mainDbFile = await resolveMainDbFile()
    return jsonOk({
      backups: mainDbFile ? listBackups(backupDirOf(mainDbFile)) : [],
      last: backupHealthSnapshot(),
    })
  }, 'admin:backup')
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN')
    const result = await runHotBackup({ actorId: user.id })
    return jsonOk(result, result.ok ? 200 : 500)
  }, 'admin:backup')
}
