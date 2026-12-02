// منطق دستیار هوشمند کارا — فقط backend (وابسته به db و SDK سروری)
// سه بخش: computeMetrics (متریک‌های خام سازمان)، generateInsights (مدل زبانی)،
// heuristicInsights (قواعد قطعی فارسی به‌عنوان فالبک آفلاین)

import ZAI from 'z-ai-web-dev-sdk'
import { db } from '@/lib/db'

// ─── متریک‌های خام ورودی تحلیل ───
export type InsightMetrics = {
  paidRevenue30d: number // جمع فاکتورهای پرداخت‌شده در ۳۰ روز اخیر (تومان)
  paidRevenuePrev30d: number // جمع پرداخت‌شده‌های ۳۰ روز قبل از آن
  revenueChangePct: number | null // درصد تغییر (null وقتی دوره قبل صفر است)
  unpaidIssuedCount: number // تعداد فاکتورهای صادرشده/ارسال‌شده پرداخت‌نشده
  unpaidIssuedTotal: number // جمع مبلغ فاکتورهای معوق (تومان)
  walletBalance: number // موجودی کیف پول سازمان
  planPrice: number // قیمت پلن فعال (۰ اگر اشتراکی نیست)
  planName: string | null
  customersCount: number
  invoicesThisMonth: number
  monthlyInvoiceQuota: number | null // سقف فاکتور ماهانه پلن (null = نامحدود)
}

export type InsightItem = { title: string; body: string; tone: 'positive' | 'warning' | 'info' }

// ─── محاسبه متریک‌ها با کوئری‌های موازی ───
export async function computeMetrics(orgId: string): Promise<InsightMetrics> {
  const now = Date.now()
  const d30 = new Date(now - 30 * 24 * 60 * 60 * 1000)
  const d60 = new Date(now - 60 * 24 * 60 * 60 * 1000)
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1))

  const [paid30, paidPrev, unpaid, wallet, sub, customersCount, invoicesThisMonth] = await Promise.all([
    db.invoice.aggregate({ where: { orgId, paidAt: { gte: d30 } }, _sum: { total: true } }),
    db.invoice.aggregate({ where: { orgId, paidAt: { gte: d60, lt: d30 } }, _sum: { total: true } }),
    // فاکتورهای صادرشده/ارسال‌شده که هنوز پرداخت نشده‌اند (معوق)
    db.invoice.aggregate({
      where: { orgId, status: { in: ['ISSUED', 'SENT'] } },
      _sum: { total: true },
      _count: { _all: true },
    }),
    db.wallet.findUnique({ where: { orgId } }),
    // اشتراک فعال با include کافی — مستقل از entitlements.ts
    db.subscription.findFirst({
      where: { orgId, status: { in: ['ACTIVE', 'GRACE'] } },
      orderBy: { createdAt: 'desc' },
      include: { planVersion: { include: { plan: true, features: true } } },
    }),
    db.customer.count({ where: { orgId, deletedAt: null } }),
    db.invoice.count({ where: { orgId, createdAt: { gte: monthStart } } }),
  ])

  const paidRevenue30d = Number(paid30._sum.total ?? BigInt(0))
  const paidRevenuePrev30d = Number(paidPrev._sum.total ?? BigInt(0))
  // درصد تغییر فقط وقتی مبنا (دوره قبل) صفر نیست معنا دارد
  const revenueChangePct =
    paidRevenuePrev30d > 0
      ? Math.round(((paidRevenue30d - paidRevenuePrev30d) / paidRevenuePrev30d) * 100)
      : null

  // سقف ماهانه پلن از فیچرهای نسخه پلن — مقدار -1 یعنی نامحدود
  const featureMap = new Map(sub?.planVersion.features.map((f) => [f.key, f.value]))
  const quotaRaw = featureMap.get('maxInvoicesPerMonth')
  const quotaNum = quotaRaw === undefined ? null : Number(quotaRaw)
  const monthlyInvoiceQuota = quotaNum === null || quotaNum === -1 ? null : quotaNum

  return {
    paidRevenue30d,
    paidRevenuePrev30d,
    revenueChangePct,
    unpaidIssuedCount: unpaid._count._all,
    unpaidIssuedTotal: Number(unpaid._sum.total ?? BigInt(0)),
    walletBalance: Number(wallet?.balance ?? BigInt(0)),
    planPrice: sub ? Number(sub.planVersion.price) : 0,
    planName: sub?.planVersion.plan.name ?? null,
    customersCount,
    invoicesThisMonth,
    monthlyInvoiceQuota,
  }
}

// ─── پرامپت‌ها ───
const SYSTEM_PROMPT =
  'تو مشاور کسب‌وکار ایرانی برای سامانه حسابداری و فاکتور «کاره» هستی. ' +
  'پاسخ‌ها را فقط و فقط به‌صورت JSON معتبر می‌نویسی؛ بدون توضیح اضافه، بدون markdown و بدون backtick.'

export function buildPrompt(m: InsightMetrics): string {
  return [
    'داده‌های عملکرد یک کسب‌وکار کوچک ایرانی (مبالغ به تومان) به‌صورت JSON:',
    JSON.stringify(m),
    '',
    'دقیقاً خروجی JSON زیر را بده (بدون هیچ متن یا کد بلاک دیگر):',
    '{"insights":[{"title":"...","body":"...","tone":"positive|warning|info"}]}',
    'شرایط: دقیقاً ۳ بینش عملی و کوتاه؛ هر body حداکثر ۲ جمله؛ لحن مشاور کسب‌وکار با انگلیسی‌نویسی ممنوع؛ اعداد مبلغ با واحد تومان؛ tone فقط یکی از positive یا warning یا info.',
  ].join('\n')
}

// ─── تولید بینش با مدل زبانی ───
const AI_TIMEOUT_MS = 15_000

type AIResponse = { choices?: { message?: { content?: string } }[] }

function toInsight(x: unknown): InsightItem | null {
  if (typeof x !== 'object' || x === null) return null
  const o = x as Record<string, unknown>
  if (typeof o.title !== 'string' || !o.title.trim()) return null
  if (typeof o.body !== 'string' || !o.body.trim()) return null
  // tone نامعتبر → info
  const tone = o.tone === 'positive' || o.tone === 'warning' ? o.tone : 'info'
  return { title: o.title.trim(), body: o.body.trim(), tone }
}

export async function generateInsights(m: InsightMetrics): Promise<InsightItem[]> {
  const zai = await ZAI.create()
  const task = zai.chat.completions.create({
    messages: [
      { role: 'assistant', content: SYSTEM_PROMPT },
      { role: 'user', content: buildPrompt(m) },
    ],
    thinking: { type: 'disabled' },
  }) as Promise<AIResponse>

  // سقف ۱۵ ثانیه — عبور از سقف یعنی شکست و رفتن به فالبک
  const timeout = new Promise<never>((_, reject) => {
    const t = setTimeout(() => reject(new Error('AI_TIMEOUT')), AI_TIMEOUT_MS)
    if (typeof t === 'object' && t !== null && 'unref' in t) (t as { unref: () => void }).unref()
  })

  const res = await Promise.race([task, timeout])
  const content = res?.choices?.[0]?.message?.content ?? ''
  if (!content) throw new Error('EMPTY_AI_RESPONSE')

  // برش محتمل‌ترین بازه JSON: از اولین { تا آخرین }
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('NO_JSON_IN_RESPONSE')
  const parsed = JSON.parse(content.slice(start, end + 1)) as { insights?: unknown }

  const arr = Array.isArray(parsed?.insights) ? parsed.insights : []
  // ساختار معتبر: آرایه ۱..۴ آیتم با title و body رشته‌ای
  if (arr.length < 1) throw new Error('EMPTY_INSIGHTS')
  const items = arr.slice(0, 4).map(toInsight).filter((x): x is InsightItem => x !== null)
  if (items.length < 1) throw new Error('INVALID_INSIGHTS_SHAPE')
  return items
}

// ─── فالبک آفلاین: قواعد قطعی فارسی ───
// در نبودِ مدل زبانی یا خطای آن، بینش‌های قابل‌اعتماد از قوانین ثانیه‌ای ساخته می‌شوند
export function heuristicInsights(m: InsightMetrics): InsightItem[] {
  const out: InsightItem[] = []

  // ۱) روند درآمد پرداخت‌شده
  if (m.revenueChangePct !== null && m.revenueChangePct > 10) {
    out.push({
      title: 'رشد درآمد پرداخت‌شده',
      body: `درآمد پرداخت‌شده ۳۰ روز اخیر حدود ${m.revenueChangePct.toLocaleString('fa-IR')}٪ بیشتر از دوره قبل است. همین ریتم صدور و پیگیری فاکتور را در هفته‌های بعد حفظ کنید.`,
      tone: 'positive',
    })
  } else if (m.revenueChangePct !== null && m.revenueChangePct < -10) {
    out.push({
      title: 'افت درآمد نسبت به دوره قبل',
      body: `درآمد پرداخت‌شده حدود ${Math.abs(m.revenueChangePct).toLocaleString('fa-IR')}٪ افت کرده است. صدور فاکتورها را جلو بیندازید و شرایط پرداخت را برای مشتریان فعلی ساده‌تر کنید.`,
      tone: 'warning',
    })
  }

  // ۲) وصول مطالبات معوق
  if (m.unpaidIssuedCount > 0) {
    out.push({
      title: 'پیگیری وصول مطالبات',
      body: `${m.unpaidIssuedCount.toLocaleString('fa-IR')} فاکتور صادرشده به‌جای ${m.unpaidIssuedTotal.toLocaleString('fa-IR')} تومان هنوز پرداخت نشده‌اند. اولویت این هفته را تماس و یادآوری برای وصول بگذارید.`,
      tone: 'warning',
    })
  }

  // ۳) شارژ کیف پول برای تمدید خودکار
  if (m.planPrice > 0 && m.walletBalance < m.planPrice) {
    out.push({
      title: 'شارژ کیف پول برای تمدید خودکار',
      body: `موجودی کیف پول برای پوشش قیمت پلن «${m.planName ?? 'فعلی'}» کافی نیست. برای جلوگیری از توقف سرویس، کیف پول را قبل از تاریخ تمدید شارژ کنید.`,
      tone: 'warning',
    })
  }

  // ۴) نزدیک شدن به سقف فاکتور ماهانه پلن
  if (m.monthlyInvoiceQuota !== null && m.monthlyInvoiceQuota > 0 && m.invoicesThisMonth >= Math.ceil(m.monthlyInvoiceQuota * 0.8)) {
    out.push({
      title: 'نزدیک شدن به سقف فاکتور ماه',
      body: `این ماه ${m.invoicesThisMonth.toLocaleString('fa-IR')} از ${m.monthlyInvoiceQuota.toLocaleString('fa-IR')} سهمیه فاکتور پلن مصرف شده است. اگر روند ادامه داشته باشد، برای صدور بدون محدودیت به ارتقای پلن نیاز دارید.`,
      tone: 'warning',
    })
  }

  // ۵) توسعه دایره مشتریان
  if (m.customersCount < 3) {
    out.push({
      title: 'توسعه دایره مشتریان',
      body: 'تعداد مشتریان ثبت‌شده در CRM کم است. افزودن مشتریان جدید، پایه فروش پایدارتر و گزارش‌های دقیق‌تری برای تصمیم‌گیری می‌سازد.',
      tone: 'info',
    })
  }

  // ۶) شروع مسیر درآمد
  if (m.paidRevenue30d === 0) {
    out.push({
      title: 'شروع مسیر درآمد',
      body: 'در ۳۰ روز اخیر پرداختی ثبت نشده است. اولین فاکتور را صادر کنید و برای پرداخت سریع‌تر، وضعیت و مهلت فاکتور را با مشتری هماهنگ کنید.',
      tone: 'info',
    })
  }

  // فالبک نهایی: هیچ قاعده‌ای فعال نشد یعنی وضعیت سالم است
  if (out.length === 0) {
    out.push({
      title: 'وضعیت پایدار و سالم',
      body: 'شاخص‌های مالی سازمان در محدوده سالم قرار دارند. برای رشد بیشتر، هر هفته گزارش وضعیت فاکتورها را مرور و فاکتورهای جدید را سریع صادر کنید.',
      tone: 'positive',
    })
  }

  return out.slice(0, 3)
}
