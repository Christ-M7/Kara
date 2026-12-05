// منطق دستیار مکالمه‌ای کارا — فقط backend (دلتا ۵.۰-۶)
// بافت داده سازمان (متریک‌ها + چک‌ها + هزینه‌ها + معوق‌ها) → مدل زبانی با سقف زمانی
// → در هر خطا، پاسخ قطعی فارسی بر پایه تشخیص نیت (heuristic) — endpoint هرگز 5xx نمی‌دهد.

import ZAI from 'z-ai-web-dev-sdk'
import { db } from '@/lib/db'
import { computeMetrics } from './insights'

export type ChatTurn = { role: 'user' | 'assistant'; content: string }

// ─── بافت سازمانی ───
type AssistantContext = Awaited<ReturnType<typeof computeAssistantContext>>

export async function computeAssistantContext(orgId: string) {
  const now = new Date()
  const d30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  const d14 = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000)

  // موازی: متریک‌های پایه + هزینه‌ها + چک‌های سررسید نزدیک + بزرگ‌ترین بدهکاران
  const [metrics, expenses30, chequesDue, overdueByCustomer, quotesCount] = await Promise.all([
    computeMetrics(orgId),
    db.expense.aggregate({ where: { orgId, spentAt: { gte: d30 } }, _sum: { amount: true } }),
    db.cheque.aggregate({
      where: { orgId, status: 'IN_HAND', dueDate: { lte: d14 } },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    db.invoice.findMany({
      where: { orgId, status: { in: ['ISSUED', 'SENT'] }, dueDate: { lt: now } },
      select: { total: true, customer: { select: { name: true } } },
      take: 2000,
    }),
    db.invoice.count({ where: { orgId, status: 'QUOTE' } }),
  ])

  // سه بدهکار بزرگ بر پایه جمع فاکتورهای سررسیدگذشته
  const byCustomer = new Map<string, number>()
  for (const inv of overdueByCustomer) {
    byCustomer.set(inv.customer.name, (byCustomer.get(inv.customer.name) ?? 0) + Number(inv.total))
  }
  const topDebtors = [...byCustomer.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, amount]) => ({ name, amount }))

  return {
    ...metrics,
    expenses30d: Number(expenses30._sum.amount ?? BigInt(0)),
    chequesDue14dTotal: Number(chequesDue._sum.amount ?? BigInt(0)),
    chequesDue14dCount: chequesDue._count._all,
    topDebtors,
    quotesOpen: quotesCount,
  }
}

// ─── پرامپت مکالمه ───
const CHAT_SYSTEM_PROMPT =
  'تو دستیار مالی «کارا» برای کسب‌وکارهای کوچک ایرانی هستی. ' +
  'فقط با داده‌های JSON ارائه‌شده درباره کسب‌وکار کاربر پاسخ بده؛ داده بیرونی حدس نزن. ' +
  'پاسخ فارسی، دوستانه، کوتاه (حداکثر ۴ جمله) و عملی باشد. اعداد مبلغ با واحد تومان و جداکننده هزارگان فارسی. ' +
  'پیشنهادها برای صاحب کسب‌وکار کوچک کاربردی باشند. markdown و انگلیسی‌نویسی ممنوع.'

const CHAT_TIMEOUT_MS = 15_000
const MAX_TURNS = 10 // ۵ پرسش و پاسخ آخر — سقف بافت برای هزینه توکن

type AIResponse = { choices?: { message?: { content?: string } }[] }

function buildChatMessages(ctx: AssistantContext, history: ChatTurn[]): { role: 'assistant' | 'user'; content: string }[] {
  const dataNote = [
    'داده واقعی سازمان کاربر (مبالغ به تومان):',
    JSON.stringify(ctx),
    'بر اساس همین داده‌ها به آخرین پیام کاربر پاسخ بده.',
  ].join('\n')

  const trimmed = history.slice(-MAX_TURNS).map((t) => ({
    role: t.role === 'assistant' ? ('assistant' as const) : ('user' as const),
    content: String(t.content).slice(0, 1500),
  }))

  return [{ role: 'assistant', content: CHAT_SYSTEM_PROMPT }, { role: 'user', content: dataNote }, ...trimmed]
}

export async function generateChatReply(ctx: AssistantContext, history: ChatTurn[]): Promise<string> {
  const zai = await ZAI.create()
  const task = zai.chat.completions.create({
    messages: buildChatMessages(ctx, history),
    thinking: { type: 'disabled' },
  }) as Promise<AIResponse>

  const timeout = new Promise<never>((_, reject) => {
    const t = setTimeout(() => reject(new Error('AI_TIMEOUT')), CHAT_TIMEOUT_MS)
    if (typeof t === 'object' && t !== null && 'unref' in t) (t as { unref: () => void }).unref()
  })

  const res = await Promise.race([task, timeout])
  const content = res?.choices?.[0]?.message?.content ?? ''
  if (!content.trim()) throw new Error('EMPTY_AI_RESPONSE')
  return content.trim().slice(0, 2000)
}

// ─── فالبک آفلاین: پاسخ قطعی فارسی بر پایه نیت ───
const fa = (n: number) => n.toLocaleString('fa-IR')

export function heuristicReply(ctx: AssistantContext, question: string): string {
  const q = question.toLowerCase()

  // نیت: معوق / مطالبات
  if (/(معوق|مطلب|بدهکار|سررسید|وصول|نشده|بدهی)/.test(q)) {
    let reply = `در حال حاضر ${fa(ctx.unpaidIssuedCount)} فاکتور صادرشده به مبلغ ${fa(ctx.unpaidIssuedTotal)} تومان وصول نشده است.`
    if (ctx.topDebtors.length > 0) {
      const parts = ctx.topDebtors.map((d) => `${d.name} (${fa(d.amount)} تومان)`).join('، ')
      reply += ` بزرگ‌ترین بدهکارها: ${parts}.`
      reply += ' اولویت این هفته تماس و یادآوری برای همین حساب‌ها باشد.'
    } else if (ctx.unpaidIssuedCount === 0) {
      reply += ' الان هیچ فاکتور سررسیدگذشته‌ای ندارید — وضعیت وصول بسیار خوب است.'
    }
    return reply
  }

  // نیت: هزینه
  if (/(هزینه|خرج|هزینه‌ها)/.test(q)) {
    return `هزینه‌های ثبت‌شده در ۳۰ روز اخیر ${fa(ctx.expenses30d)} تومان است. برای دیدن تفکیک دسته‌ها و گزارش سود و زیان، بخش «گزارش‌ها» را باز کنید.`
  }

  // نیت: چک
  if (/(چک)/.test(q)) {
    return `${fa(ctx.chequesDue14dCount)} چک در دست در ۱۴ روز آینده سررسید می‌شود با جمع ${fa(ctx.chequesDue14dTotal)} تومان. مدیریت وضعیت‌ها (وصول، برگشت، ابطال) در بخش «چک‌ها» انجام می‌شود.`
  }

  // نیت: سود / سود و زیان
  if (/(سود|زیان|درآمد|فروش|دست‌مزد ناخالص|گزارش مالی)/.test(q)) {
    const net = ctx.paidRevenue30d - ctx.expenses30d
    const tone = net >= 0 ? 'مثبت' : 'منفی'
    return `در ۳۰ روز اخیر درآمد پرداخت‌شده ${fa(ctx.paidRevenue30d)} تومان و هزینه‌ها ${fa(ctx.expenses30d)} تومان بوده است؛ تراز ناخالص ${fa(net)} تومان (${tone}). گزارش کامل ماهانه با تفکیک دسته‌ها در «گزارش‌ها» در دسترس است.`
  }

  // نیت: پلن / اشتراک / کیف پول
  if (/(پلن|اشتراک|کیف پول|شارژ|تعرفه|قیمت)/.test(q)) {
    const quota = ctx.monthlyInvoiceQuota
    let reply = `پلن فعال شما «${ctx.planName ?? 'رایگان'}» است و موجودی کیف پول ${fa(ctx.walletBalance)} تومان.`
    if (quota !== null) reply += ` این ماه ${fa(ctx.invoicesThisMonth)} از ${fa(quota)} سهمیه فاکتور مصرف شده.`
    else reply += ` این ماه ${fa(ctx.invoicesThisMonth)} فاکتور ثبت کرده‌اید.`
    if (ctx.planPrice > 0 && ctx.walletBalance < ctx.planPrice) {
      reply += ' برای تمدید خودکار، کیف پول را پیش از تاریخ تمدید شارژ کنید.'
    }
    return reply
  }

  // نیت: مشتری
  if (/(مشتری)/.test(q)) {
    return `در CRM شما ${fa(ctx.customersCount)} مشتری ثبت شده است. خلاصه حساب هر مشتری از صفحه مشتریان در دسترس است و افزودن مشتری جدید چند ثانیه طول می‌کشد.`
  }

  // نیت: پیشفاکتور
  if (/(پیشفاکتور|پیش فاکتور|کوت)/.test(q)) {
    return `در حال حاضر ${fa(ctx.quotesOpen)} پیشفاکتور باز دارید. پس از پذیرش مشتری، از صفحه فاکتورها گزینه «تبدیل به فاکتور» را بزنید تا پیش‌نویس رسمی ساخته شود.`
  }

  // نیت: کمک / سلام
  if (/(سلام|کمک|چیکار|چه کار|راهنما|می‌تونی|بلدی)/.test(q)) {
    return 'من دستیار مالی کارا هستم؛ بر پایه داده واقعی سازمان شما پاسخ می‌دهم. درباره درآمد و معوق‌ها، هزینه‌ها، چک‌های سررسید، سود و زیان یا وضعیت پلن و کیف پول بپرسید.'
  }

  // پیش‌فرض: خلاصه وضعیت
  let reply = `خلاصه امروز: درآمد پرداخت‌شده ۳۰ روز ${fa(ctx.paidRevenue30d)} تومان، ${fa(ctx.unpaidIssuedCount)} فاکتور معوق به مبلغ ${fa(ctx.unpaidIssuedTotal)} تومان و هزینه‌های ۳۰ روز ${fa(ctx.expenses30d)} تومان.`
  if (ctx.chequesDue14dCount > 0) {
    reply += ` ${fa(ctx.chequesDue14dCount)} چک هم در دو هفته آینده سررسید می‌شود.`
  }
  return reply
}
