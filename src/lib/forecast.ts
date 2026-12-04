// موتور پیش‌بینی جریان نقدی کارا (دلتا ۳.۵-۲) — فقط backend
// مدل قطعی و قابل‌تست: خط پایه جریان ورودی + وصول مطالبات وزن‌شده بر اساس
// میانگین زمان وصول تاریخی؛ سه سناریوی بدبینانه/محتمل/خوش‌بینانه.
// هیچ مدل زبانی در محاسبه اعداد دخالت ندارد — خروجی کاملاً تکرارپذیر است.

import { db } from '@/lib/db'

export type ForecastMetrics = {
  paidRevenue30d: number // ورودی نقدی ۳۰ روز اخیر (تومان)
  runRate30: number // میانگین ورودی روزانه بر پایه ۳۰ روز اخیر
  avgDaysToPay: number | null // میانگین فاصله صدور تا پرداخت (روز) — null بدون سابقه
  receivablesTotal: number // جمع مطالبات باز (صادرشده/ارسال‌شده)
  receivablesCount: number
  overdueTotal: number // مطالبات سررسید گذشته
  overdueCount: number
}

export type ForecastScenario = {
  horizon: number // ۳۰ | ۶۰ | ۹۰ روز
  pessimistic: number
  expected: number
  optimistic: number
}

export type ForecastResult = {
  metrics: ForecastMetrics
  scenarios: ForecastScenario[]
  narrative: string[]
}

// ضرایب سناریوها — سهم مطالباتی که در افق وصول واقعاً نقد می‌شود
const SCENARIO_SHARE = { pessimistic: 0.5, expected: 0.75, optimistic: 0.9 } as const
// در نبود سابقه پرداخت، پنجره وصول محافظه‌کارانه ۴۵ روز فرض می‌شود
const DEFAULT_COLLECTION_DAYS = 45

export async function computeForecast(orgId: string): Promise<ForecastResult> {
  const now = Date.now()
  const d30 = new Date(now - 30 * 24 * 60 * 60 * 1000)
  const d90 = new Date(now - 90 * 24 * 60 * 60 * 1000)
  const d180 = new Date(now - 180 * 24 * 60 * 60 * 1000)
  const nowDate = new Date(now)

  const [paid30, paidHistory, receivables, overdue] = await Promise.all([
    db.invoice.aggregate({ where: { orgId, paidAt: { gte: d30 } }, _sum: { total: true } }),
    // سابقه وصول: فاکتورهای پرداخت‌شده با تاریخ صدور/ساخت در ۱۸۰ روز اخیر
    db.invoice.findMany({
      where: { orgId, status: 'PAID', paidAt: { not: null, gte: d180 }, createdAt: { gte: d180 } },
      select: { issueDate: true, createdAt: true, paidAt: true },
      take: 300,
    }),
    db.invoice.aggregate({
      where: { orgId, status: { in: ['ISSUED', 'SENT'] } },
      _sum: { total: true },
      _count: { _all: true },
    }),
    db.invoice.aggregate({
      where: { orgId, status: { in: ['ISSUED', 'SENT'] }, dueDate: { lt: nowDate } },
      _sum: { total: true },
      _count: { _all: true },
    }),
  ])

  const paidRevenue30d = Number(paid30._sum.total ?? BigInt(0))
  const runRate30 = Math.round(paidRevenue30d / 30)

  // میانگین زمان وصول — هر نمونه با سقف ۱۲۰ روز (فاکتورهای خیلی دیرپرداخت نمونه آماری پرنویز نیستند)
  const samples = paidHistory
    .map((inv) => {
      const start = inv.issueDate ?? inv.createdAt
      const end = inv.paidAt!
      return Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000))
    })
    .filter((d) => d >= 0)
    .map((d) => Math.min(d, 120))
  const avgDaysToPay =
    samples.length > 0
      ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length)
      : null

  const receivablesTotal = Number(receivables._sum.total ?? BigInt(0))
  const receivablesCount = receivables._count._all
  const overdueTotal = Number(overdue._sum.total ?? BigInt(0))
  const overdueCount = overdue._count._all

  // سهم وصول در افق h: اگر میانگین وصول ۱۵ روز باشد، در افق ۳۰ روز تقریباً کل
  // یک چرخه وصول می‌شود؛ در افق ۹۰ روز چند چرخه — سقف ۱ (فراتر از مطالبات جمع نمی‌شود)
  const collectionDays = avgDaysToPay ?? DEFAULT_COLLECTION_DAYS
  const shareOf = (h: number) => Math.min(1, h / Math.max(collectionDays, 1))

  const scenarios: ForecastScenario[] = [30, 60, 90].map((h) => ({
    horizon: h,
    pessimistic: Math.round(h * runRate30 + receivablesTotal * shareOf(h) * SCENARIO_SHARE.pessimistic),
    expected: Math.round(h * runRate30 + receivablesTotal * shareOf(h) * SCENARIO_SHARE.expected),
    optimistic: Math.round(h * runRate30 + receivablesTotal * shareOf(h) * SCENARIO_SHARE.optimistic),
  }))

  return {
    metrics: {
      paidRevenue30d,
      runRate30,
      avgDaysToPay,
      receivablesTotal,
      receivablesCount,
      overdueTotal,
      overdueCount,
    },
    scenarios,
    narrative: buildNarrative({
      runRate30,
      avgDaysToPay,
      receivablesTotal,
      receivablesCount,
      overdueTotal,
      overdueCount,
      paidRevenue30d,
    }),
  }
}

// روایت تحلیلی فارسی — قواعد قطعی؛ ۱ تا ۳ جمله بر اساس وضعیت واقعی داده‌ها
export function buildNarrative(m: {
  runRate30: number
  avgDaysToPay: number | null
  receivablesTotal: number
  receivablesCount: number
  overdueTotal: number
  overdueCount: number
  paidRevenue30d: number
}): string[] {
  const out: string[] = []
  const fa = (n: number) => n.toLocaleString('fa-IR')

  if (m.overdueCount > 0) {
    out.push(
      `${fa(m.overdueCount)} فاکتور به‌جای ${fa(m.overdueTotal)} تومان از سررسید گذشته است؛ اولویت اول نقدینگی، وصول همین مطالبات معوق است.`,
    )
  }
  if (m.receivablesCount > 0 && m.paidRevenue30d === 0) {
    out.push(
      `در ۳۰ روز اخیر پرداختی ثبت نشده اما ${fa(m.receivablesCount)} فاکتور باز دارید؛ با دکمه «یادآوری پرداخت» پیگیری را آغاز کنید.`,
    )
  }
  if (m.avgDaysToPay !== null) {
    out.push(
      `میانگین زمان وصول مشتریان حدود ${fa(m.avgDaysToPay)} روز است؛ برنامه‌ریزی هزینه‌های ثابت را روی همین افق ببندید.`,
    )
  }
  if (out.length === 0) {
    out.push(
      m.runRate30 > 0
        ? 'روند ورودی نقدینگی پایدار است؛ برای رشد، صدور فاکتورهای جدید را در همین ریتم ادامه دهید.'
        : 'هنوز داده کافی برای پیش‌بینی وجود ندارد؛ با ثبت مشتری و صدور فاکتور، مدل جریان نقدی شکل می‌گیرد.',
    )
  }
  return out.slice(0, 3)
}
