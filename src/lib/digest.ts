import { db } from '@/lib/db'
import { computeForecast } from '@/lib/forecast'

/*
  موتور خلاصهٔ هفتگی کارا (نسخهٔ ۱۵.۰) — استخراج منطق خلاصه از مسیر API
  تا زمان‌بند هم بتواند اعلان «WEEKLY_DIGEST» دورهای بسازد بدون تکرار کد.
  ترکیب قطعی فارسی از داده واقعی سازمان؛ هیچ مدل زبانی دخالت ندارد.
*/

const DAY_MS = 24 * 60 * 60 * 1000

const faNum = (v: number) => v.toLocaleString('fa-IR')
const faC = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

export type DigestResult = { title: string; lines: string[] }

/** ساخت خلاصهٔ هفتگی یک سازمان — برای API داشبورد و اعلان دورهای زمان‌بند */
export async function buildDigest(org: { id: string; name: string }): Promise<DigestResult> {
  const now = Date.now()
  const d7 = new Date(now - 7 * DAY_MS)
  const d14 = new Date(now - 14 * DAY_MS)
  const d30 = new Date(now - 30 * DAY_MS)

  const [paid7, paidPrev7, overdueAgg, expense30, forecast] = await Promise.all([
    db.invoice.aggregate({ _sum: { total: true }, _count: true, where: { orgId: org.id, status: 'PAID', paidAt: { gte: d7 } } }),
    db.invoice.aggregate({ _sum: { total: true }, where: { orgId: org.id, status: 'PAID', paidAt: { gte: d14, lt: d7 } } }),
    db.invoice.aggregate({
      _sum: { total: true },
      _count: true,
      where: { orgId: org.id, status: { in: ['ISSUED', 'SENT'] }, dueDate: { lt: new Date(now) } },
    }),
    db.expense.aggregate({ _sum: { amount: true }, where: { orgId: org.id, spentAt: { gte: d30 } } }),
    computeForecast(org.id),
  ])

  const paid7Total = Number(paid7._sum.total ?? 0)
  const paid7Count = paid7._count ?? 0
  const prev7Total = Number(paidPrev7._sum.total ?? 0)
  const overdueTotal = Number(overdueAgg._sum.total ?? 0)
  const overdueCount = overdueAgg._count ?? 0
  const expense30Total = Number(expense30._sum.amount ?? 0)
  const expected30 = forecast.scenarios.find((s) => s.horizon === 30)?.expected ?? 0

  const deltaPct = prev7Total > 0 ? Math.round(((paid7Total - prev7Total) / prev7Total) * 100) : null

  const lines: string[] = []
  lines.push(
    paid7Count === 0
      ? 'این هفته پرداختی ثبت نشده — فعال‌سازی یادآوری‌ها و لینک پرداخت عمومی را در اولویت بگذارید'
      : `پرداخت هفته: ${faC(paid7Total)} تومان در ${faNum(paid7Count)} فاکتور${
          deltaPct === null ? ' — هفته قبل مبنا ندارد' : deltaPct >= 0 ? ` — ${faNum(deltaPct)}٪ رشد در برابر هفته قبل` : ` — ${faNum(Math.abs(deltaPct))}٪ افت در برابر هفته قبل`
        }`,
  )
  lines.push(
    overdueCount === 0
      ? 'هیچ فاکتور سررسیدگذشته‌ای وجود ندارد — عملیات وصول پاکیزه است'
      : `${faNum(overdueCount)} فاکتور سررسیدگذشته به ارزش ${faC(overdueTotal)} تومان — یادآوری گروهی میانگین وصول را مستقیم بالا می‌برد`,
  )
  lines.push(`پیش‌بینی ورودی نقدی ۳۰ روز آینده (سناریوی محتمل): ${faC(expected30)} تومان`)
  lines.push(
    expense30Total === 0
      ? 'هزینه ثبت‌شده در ۳۰ روز اخیر وجود ندارد — ساختار هزینه را در سود و زیان کامل کنید'
      : `هزینه ۳۰ روز اخیر: ${faC(expense30Total)} تومان — بازبینی دسته‌های سنگین در گزارش سود و زیان`,
  )
  lines.push(
    overdueCount > 0
      ? 'اولویت این هفته: بستن پرونده معوق‌ها پیش از فروش جدید'
      : 'اولویت این هفته: رشد — صدور فاکتور جدید، پیگیری مشتریان نوظهور در ماتریس ارزش',
  )

  return { title: `خلاصه هفتگی «${org.name}»`, lines }
}

/**
 * اعلان دورهای خلاصهٔ هفتگی برای همهٔ سازمان‌های فعال — از زمان‌بند فراخوانی می‌شود.
 * گشت‌زنی هفتگی: یک هفتهٔ ISO ساده به‌عنوان کلید؛ خروجی: تعداد اعلان‌های ساخته‌شده.
 * سازمان‌های بی‌فعالیتِ ۳۰ روزه (بدون هیچ فاکتور) اعلان نمی‌گیرند — ضدهرزنامه.
 */
export async function runWeeklyDigestNotifications(): Promise<number> {
  const now = new Date()
  const weekIndex = Math.floor(now.getTime() / (7 * DAY_MS))
  const d30 = new Date(now.getTime() - 30 * DAY_MS)

  const orgs = await db.organization.findMany({
    where: { status: 'ACTIVE' },
    select: { id: true, name: true, _count: { select: { invoices: true } } },
    take: 2000,
  })

  let created = 0
  for (const org of orgs) {
    try {
      // دروازهٔ فعالیت — سازمان بدون هیچ فاکتور هرگز اعلان هفتگی نمی‌گیرد
      if (org._count.invoices === 0) continue
      const recent = await db.invoice.findFirst({
        where: { orgId: org.id, createdAt: { gte: d30 } },
        select: { id: true },
      })
      if (!recent) continue

      // پرهیز از تکرار — یک اعلان در هر هفتهٔ ISO برای هر سازمان
      const exists = await db.notification.findFirst({
        where: { orgId: org.id, kind: 'WEEKLY_DIGEST', createdAt: { gte: new Date(now.getTime() - 6.5 * DAY_MS) } },
        select: { id: true },
      })
      if (exists) continue

      const digest = await buildDigest({ id: org.id, name: org.name })
      await db.notification.create({
        data: {
          orgId: org.id,
          userId: null,
          kind: 'WEEKLY_DIGEST',
          title: digest.title,
          body: digest.lines.join('\n'),
        },
      })
      created += 1
      void weekIndex
    } catch (error) {
      console.error('[digest] ساخت اعلان هفتگی ناموفق بود — سازمان:', org.id, error)
    }
  }
  return created
}
