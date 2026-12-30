import { type NextRequest } from 'next/server'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireUser, requireSystemRole } from '@/lib/auth'
import { guardRate } from '@/lib/rate-limit'
import {
  maintenanceSnapshot,
  readMaintenanceState,
  openMaintenance,
  closeMaintenance,
  maintenanceHealthCounters,
  MAINTENANCE_MIN_MINUTES,
  MAINTENANCE_MAX_MINUTES,
} from '@/lib/maintenance'

/*
  فاز P7 (نسخهٔ ۵۱.۰) — API کنترل حالت تعمیرات (کلید اپراتور در حادثه)
   GET  /api/admin/maintenance — وضعیت جاری + شمارنده‌های سلامت
   POST /api/admin/maintenance — باز کردن / بستن تعمیرات
  گارد: GET برای SUPERADMIN/AUDITOR (خواندنی — هم‌قرارداد پایش P6)؛ POST فقط
  SUPERADMIN — انسداد کل سرویس تصمیم نقش عملیاتی است، نه بینندهٔ پایش.
  خانوادهٔ متریک «admin:maintenance» زیر پایش P2 می‌ماند؛ خود این مسیر از گیت
  تعمیرات مستثناست (بستن حادثه باید همیشه ممکن باشد — قرارداد RUNBOOK §۱۳).
*/

type MaintenanceBody = {
  action?: string
  message?: string | null
  minutes?: number | null
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN', 'AUDITOR')
    const snap = await maintenanceSnapshot()
    const state = await readMaintenanceState()
    return jsonOk({
      ...snap,
      openedBy: state.openedBy,
      counters: maintenanceHealthCounters(),
    })
  }, 'admin:maintenance')
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req)
    requireSystemRole(user, 'SUPERADMIN')
    // گارد نرخ عملیاتی — کلید تعمیرات نباید زیر طوفان درخواست فشار ببیند
    guardRate(`admin:maintenance:${user.id}`, 10, 60_000, 'تغییر وضعیت تعمیرات بیش از حد مجاز است')

    const body = await readJson<MaintenanceBody>(req)
    const action = typeof body.action === 'string' ? body.action : ''
    if (action !== 'open' && action !== 'close') {
      throw new ApiError('عملیات باید «open» یا «close» باشد', 400, 'BAD_ACTION')
    }

    if (action === 'close') {
      const res = await closeMaintenance(user.id)
      return jsonOk({
        action: 'close',
        wasActive: res.wasActive,
        ...(res.state ?? {}),
      })
    }

    // action === 'open'
    if (body.minutes !== undefined && body.minutes !== null) {
      const m = body.minutes
      if (typeof m !== 'number' || !Number.isFinite(m)) {
        throw new ApiError(`مهلت باید عدد دقیقه باشد (${MAINTENANCE_MIN_MINUTES} تا ${MAINTENANCE_MAX_MINUTES})`, 400, 'BAD_MINUTES')
      }
    }
    let minutes: number | null = null
    if (body.minutes !== undefined && body.minutes !== null) {
      const rounded = Math.round(body.minutes as number)
      if (rounded > 0) minutes = Math.min(Math.max(rounded, MAINTENANCE_MIN_MINUTES), MAINTENANCE_MAX_MINUTES)
    }
    const res = await openMaintenance({
      message: typeof body.message === 'string' ? body.message : null,
      minutes,
      actorId: user.id,
    })
    if (!res.ok || !res.state) {
      throw new ApiError(res.error ?? 'باز کردن تعمیرات شکست خورد', 500, 'MAINTENANCE_OPEN_FAILED')
    }
    return jsonOk({
      action: 'open',
      ...res.state,
    })
  }, 'admin:maintenance')
}
