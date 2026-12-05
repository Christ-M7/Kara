import { type NextRequest } from 'next/server'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit, logEvent } from '@/lib/audit'
import { runDueRecurrences } from '@/lib/recurrence'

/*
  اجرای دستی سررسیدهای سازمان — دلتا ۵.۰-۱
  فرمان «اجرا در لحظه» برای مالک/مدیر: همه سررسیدهای گذشته سازمان اکنون پردازش می‌شوند.
  موتور درون‌شِی با زمان‌بند سراسری هم‌قفل است؛ اجرای دوباره همان سررسید فاکتور تکراری نمی‌سازد.
*/
const RUN_ROLES = ['OWNER', 'ADMIN']

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...RUN_ROLES)
    const result = await runDueRecurrences(org.id)
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'recurrence.run',
      entity: 'recurrence',
      entityId: null,
      after: { processed: result.processed, created: result.createdInvoiceIds.length, skipped: result.skipped, errors: result.errors },
    })
    if (result.createdInvoiceIds.length > 0) {
      await logEvent('recurrence_run', org.id, user.id, { created: result.createdInvoiceIds.length })
    }
    return jsonOk({ ...result })
  })
}
