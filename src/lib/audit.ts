import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { withLock } from '@/lib/lock'

// Audit Log تغییرناپذیر — فقط درج؛ در نسخه عملیاتی با WAL و دسترسی
// فقط-الحاق در دیتابیس جداگانه نگهداری می‌شود.
//
// دلتا ۳.۵-۱ — زنجیره هش ضدتلاث (Tamper-evident chain):
// هر رکورد hashِ خود را از ترکیب prevHash و فیلدهای رکورد می‌سازد؛
// prevHash هر رکورد برابر hashِ رکورد قبلی (به‌ترتیب createdAt,id) است.
// هر دستکاری در فیلدهای یک رکورد، hash آن را نامعتبر و زنجیره را می‌شکند.
//
// نکات پیاده‌سازی (اصلاح ۳.۵ پس از استرس‌تست موازی):
// ۱) createdAt صریح + hash پیش‌محاسبه → درج اتمی تک‌کوئری (نسخه دوکوئری
//    create+update زیر بار موازی Timeout می‌گرفت).
// ۲) id رکورد در hash نقش ندارد — تا درج اتمی بدون دانستن id ممکن باشد.
// ۳) نوشتن با قفل سراسری (globalThis) سریال می‌شود تا دو رکورد بر سر
//    prevHash یکسان رقابت نکنند؛ پیش‌خوانی prevHash داخل همان قفل است.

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
    const beforeStr = safeStringify(entry.before)
    const afterStr = safeStringify(entry.after)
    await withLock('audit-chain', async () => {
      const last = await db.auditLog.findFirst({
        where: { hash: { not: null } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { hash: true },
      })
      const prevHash = last?.hash ?? null
      const createdAt = new Date()
      await db.auditLog.create({
        data: {
          actorId: entry.actorId ?? null,
          orgId: entry.orgId ?? null,
          action: entry.action,
          entity: entry.entity,
          entityId: entry.entityId ?? null,
          before: beforeStr,
          after: afterStr,
          prevHash,
          hash: computeHash({
            prevHash,
            createdAt,
            actorId: entry.actorId ?? null,
            orgId: entry.orgId ?? null,
            action: entry.action,
            entity: entry.entity,
            entityId: entry.entityId ?? null,
            before: beforeStr,
            after: afterStr,
          }),
          createdAt,
        },
      })
    })
  } catch (error) {
    console.error('[audit] ثبت لاگ ممیز ناموفق بود', error)
  }
}

// محاسبه هش یک رکورد ممیز — قرارداد سرنده‌ای شده با جداکننده '|'
// ترتیب فیلدها قراردادی و نسخه‌دار است؛ تغییر ترتیب یعنی نسخه جدید زنجیره.
// id رکورد عمداً در hash نیست (درج اتمی بدون id ممکن می‌شود) —
// بازپروری (audit-backfill.ts) و verify از همین قرارداد مشترک استفاده می‌کنند.
export function computeHash(f: {
  prevHash: string | null
  createdAt: Date
  actorId: string | null
  orgId: string | null
  action: string
  entity: string
  entityId: string | null
  before: string | null
  after: string | null
}): string {
  const parts = [
    'v1',
    f.prevHash ?? '',
    f.createdAt.toISOString(),
    f.actorId ?? '',
    f.orgId ?? '',
    f.action,
    f.entity,
    f.entityId ?? '',
    f.before ?? '',
    f.after ?? '',
  ]
  return createHash('sha256').update(parts.join('|'), 'utf8').digest('hex')
}

// ─── راستی‌آزمایی زنجیره ممیز ───
export type ChainVerifyResult = {
  ok: boolean
  checked: number // تعداد رکوردهای دارای هش که بررسی شدند
  unguarded: number // رکوردهای بدون هش (پیش از بازپروری اولیه)
  brokenAt: string | null // id اولین رکوردی که hash آن با محاسبه مجدد نمی‌خواند
  brokenReason: 'HASH_MISMATCH' | 'CHAIN_GAP' | null
  forks: number // رکوردهایی که prevHash آن‌ها با هش رکورد قبلی زنجیره نمی‌خواند (انشعاب)
}

export async function verifyAuditChain(): Promise<ChainVerifyResult> {
  const rows = await db.auditLog.findMany({
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      actorId: true,
      orgId: true,
      action: true,
      entity: true,
      entityId: true,
      before: true,
      after: true,
      prevHash: true,
      hash: true,
      createdAt: true,
    },
  })

  let checked = 0
  let unguarded = 0
  let forks = 0
  let brokenAt: string | null = null
  let brokenReason: 'HASH_MISMATCH' | 'CHAIN_GAP' | null = null
  let lastHash: string | null = null

  for (const r of rows) {
    if (!r.hash) {
      // رکورد بدون هش — مانع ادامه زنجیره نیست ولی گارد ندارد
      unguarded++
      continue
    }
    checked++
    // بازسازی هش از فیلدهای ذخیره‌شده (همان قرارداد computeHash)
    const expected = computeHash({
      prevHash: r.prevHash,
      createdAt: r.createdAt,
      actorId: r.actorId,
      orgId: r.orgId,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      before: r.before,
      after: r.after,
    })
    if (expected !== r.hash) {
      if (brokenAt === null) {
        brokenAt = r.id
        brokenReason = 'HASH_MISMATCH'
      }
      continue
    }
    // هش خودِ رکورد معتبر است — حالا پیوستگی زنجیره
    if (lastHash !== null && r.prevHash !== lastHash) {
      // یا رکورد دستکاری‌شده prevHash را عوض کرده، یا زنجیره انشعاب دارد
      forks++
      if (brokenAt === null) {
        brokenAt = r.id
        brokenReason = 'CHAIN_GAP'
      }
    }
    lastHash = r.hash
  }

  return {
    ok: brokenAt === null && forks === 0,
    checked,
    unguarded,
    brokenAt,
    brokenReason,
    forks,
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
