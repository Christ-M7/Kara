import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

// Seed پیکربندی پایه — این اسکریپت idempotent است و فقط
// پیکربندی (پلن‌ها، نسخه‌ها، فیچرها، نرخ مالیات) را تضمین می‌کند.
// هیچ داده آزمایشی (سازمان/مشتری/فاکتور) ایجاد نمی‌شود — اسکلت خالی.

async function ensurePlan(code: string, name: string, price: number, features: Record<string, string>) {
  const plan = await db.plan.upsert({
    where: { code },
    update: { name },
    create: { code, name },
  })
  const existingVersion = await db.planVersion.findFirst({
    where: { planId: plan.id, price: BigInt(price) },
  })
  if (existingVersion) {
    // دلتا ۴.۰: backfill ویژگی‌های جدید به نسخه‌های موجود (upsert تک‌به‌تک)
    for (const [key, value] of Object.entries(features)) {
      await db.planFeature.upsert({
        where: { planVersionId_key: { planVersionId: existingVersion.id, key } },
        update: { value },
        create: { planVersionId: existingVersion.id, key, value },
      })
    }
    return
  }
  const version = await db.planVersion.create({
    data: { planId: plan.id, price: BigInt(price) },
  })
  await db.planFeature.createMany({
    data: Object.entries(features).map(([key, value]) => ({ planVersionId: version.id, key, value })),
  })
}

async function main() {
  await ensurePlan('free', 'رایگان', 0, {
    maxUsers: '1',
    maxInvoicesPerMonth: '20',
    maxCatalogItems: '20',
    moadian: 'none',
  })
  await ensurePlan('basic', 'پایه', 290_000, {
    maxUsers: '3',
    maxInvoicesPerMonth: '-1',
    maxCatalogItems: '100',
    moadian: 'included',
  })
  await ensurePlan('pro', 'حرفه‌ای', 790_000, {
    maxUsers: '10',
    maxInvoicesPerMonth: '-1',
    maxCatalogItems: '500',
    moadian: 'included',
  })
  await ensurePlan('org', 'سازمانی', 2_500_000, {
    maxUsers: '-1',
    maxInvoicesPerMonth: '-1',
    maxCatalogItems: '-1',
    moadian: 'included',
  })

  const taxCount = await db.taxRate.count()
  if (taxCount === 0) {
    await db.taxRate.create({
      data: { rate: 10, effectiveFrom: new Date() },
    })
  }

  console.log('Seed OK: پیکربندی پلن‌ها و نرخ مالیات تضمین شد (بدون داده آزمایشی)')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
