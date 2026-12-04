import { type NextRequest } from 'next/server'
import { handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { computeForecast } from '@/lib/forecast'
import { logEvent } from '@/lib/audit'

// پیش‌بینی جریان نقدی سازمان (دلتا ۳.۵-۲) — مدل قطعی با روایت قواعدی
export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const result = await computeForecast(org.id)
    // ثبت رویداد بدون بلاک کردن پاسخ
    void logEvent('forecast_viewed', org.id)
    return jsonOk(result)
  })
}
