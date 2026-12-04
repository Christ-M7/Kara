import { type NextRequest } from 'next/server'
import { handle, jsonOk } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'
import { verifyAuditChain } from '@/lib/audit'

/*
  راستی‌آزمایی زنجیره هش لاگ ممیز (دلتا ۳.۵-۱) — فقط ادمین سامانه.
  کل تاریخچه ممیز به‌ترتیب زمانی بازسازی هش می‌شود؛ هر مغایرت به‌معنای
  دستکاری مستقیم دیتابیس یا انشعاب زنجیره است.
*/
export async function GET(_req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(_req)
    requireSystemRole(user, 'SUPERADMIN', 'FINANCE', 'AUDITOR')
    const result = await verifyAuditChain()
    return jsonOk(result)
  })
}
