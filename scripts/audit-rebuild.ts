/*
  بازسازی کامل زنجیره هش لاگ ممیز — اجرا با: bun scripts/audit-rebuild.ts
  تمام رکوردها (با هش یا بدون هش) از ابتدا به‌ترتیب (createdAt,id) زنجیر
  می‌شوند. اجرای تکراری بی‌ضرر است و همان خروجی قطعی را می‌سازد (idempotent).
  قرارداد هش با src/lib/audit.ts مشترک است — id رکورد در hash نقش ندارد.
*/
import { createHash } from 'node:crypto'
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

// قرارداد هش — هماهنگ با computeHash در src/lib/audit.ts (نسخه v1)
function computeHash(f: {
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

async function main() {
  // پاک‌سازی هش‌های قبلی — بازسازی از صفر برای هم‌خوانی کامل با قرارداد جاری
  await db.auditLog.updateMany({ data: { prevHash: null, hash: null } })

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
      createdAt: true,
    },
  })

  console.log(`بازسازی زنجیره برای ${rows.length} رکورد ممیز...`)
  let lastHash: string | null = null
  for (const r of rows) {
    const hash = computeHash({
      prevHash: lastHash,
      createdAt: r.createdAt,
      actorId: r.actorId,
      orgId: r.orgId,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      before: r.before,
      after: r.after,
    })
    await db.auditLog.update({ where: { id: r.id }, data: { prevHash: lastHash, hash } })
    lastHash = hash
  }
  console.log(`تمام شد — ${rows.length} رکورد زنجیر شد.`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
