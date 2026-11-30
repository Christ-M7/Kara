import { db } from '@/lib/db'

// Audit Log تغییرناپذیر — فقط درج؛ در نسخه عملیاتی با WAL و دسترسی
// فقط-الحاق در دیتابیس جداگانه نگهداری می‌شود.

export async function logAudit(entry: {
  actorId?: string | null
  orgId?: string | null
  action: string
  entity: string
  entityId?: string | null
  before?: unknown
  after?: unknown
}) {
  try {
    await db.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        orgId: entry.orgId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        before: safeStringify(entry.before),
        after: safeStringify(entry.after),
      },
    })
  } catch (error) {
    console.error('[audit] ثبت لاگ ممیز ناموفق بود', error)
  }
}

// stringify امن در برابر BigInt و مقدار undefined
function safeStringify(value: unknown): string | null {
  if (value === undefined) return null
  try {
    return JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? Number(v) : v))
  } catch {
    return null
  }
}

// رویداد رفتاری — در فاز ۳ به پایپ‌لاین ClickHouse منتقل می‌شود
export async function logEvent(type: string, orgId?: string | null, userId?: string | null, payload?: unknown) {
  try {
    await db.event.create({
      data: {
        type,
        orgId: orgId ?? null,
        userId: userId ?? null,
        payload: safeStringify(payload),
      },
    })
  } catch (error) {
    console.error('[event] ثبت رویداد ناموفق بود', error)
  }
}
