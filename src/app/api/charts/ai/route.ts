import { type NextRequest } from 'next/server'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'
import { logEvent } from '@/lib/audit'
import ZAI from 'z-ai-web-dev-sdk'
import type { AiChartSpec, AiChartView } from '@/lib/types'

/*
  چارت‌ساز هوشمند کارا (نسخه ۸.۰) — تبدیل زبان طبیعی فارسی به دستور امن چارت.
  طراحی امنیتی: خروجی مدل زبانی هرگز مستقیم اجرا نمی‌شود — فقط یک «نمای»
  از فهرست بستهٔ ۹ گانه whitelist انتخاب می‌شود؛ هیچ کوئری/SQL/رشتهٔ دلخواه
  به دیتابیس نمی‌رود. در هر خطا یا Timeout، موتور قواعد قطعی فارسی جایگزین
  می‌شود — این endpoint هرگز 5xx نمی‌دهد.
  پیشوند «قواعدی:» = دور زدن مدل زبانی (حالت قطعی برای تست و کاربر حرفه‌ای).
*/

const AI_TIMEOUT_MS = 12_000
const MAX_QUERY_LEN = 300
const RATE_LIMIT = 12 // هر سازمان: ۱۲ درخواست در دقیقه

const VIEWS: AiChartView[] = [
  'revenue_trend',
  'daily_activity',
  'status_mix',
  'top_customers',
  'expense_mix',
  'aging',
  'vat_trend',
  'forecast',
  'pnl',
  'waterfall',
  'seasonality',
  'cohorts',
  // نسخه ۱۰.۰ — نسل سوم چارت هوشمند
  'funnel',
  'treemap',
  'scatter',
  'gauge',
  // نسخه ۱۱.۰ — نسل چهارم چارت هوشمند
  'money_flow',
  'customer_matrix',
  'revenue_mix',
  'activity_calendar',
  // نسخه ۱۲.۰ — نسل پنجم چارت هوشمند
  'ensemble',
  'yoy_cumulative',
  'invoice_histogram',
]

const CANONICAL: Record<AiChartView, { title: string; chartType: AiChartSpec['chartType']; defaultRange: 6 | 12 }> = {
  revenue_trend: { title: 'روند درآمد ماهانه', chartType: 'area', defaultRange: 6 },
  daily_activity: { title: 'نبض روزانه سازمان', chartType: 'bar', defaultRange: 12 },
  status_mix: { title: 'ترکیب وضعیت فاکتورها', chartType: 'donut', defaultRange: 12 },
  top_customers: { title: 'مشتریان برتر بر اساس پرداخت', chartType: 'bar', defaultRange: 12 },
  expense_mix: { title: 'ترکیب هزینه‌ها بر اساس دسته', chartType: 'radial', defaultRange: 12 },
  aging: { title: 'سنی مطالبات معوق', chartType: 'radial', defaultRange: 12 },
  vat_trend: { title: 'مالیات ارزش افزوده ماهانه', chartType: 'bar', defaultRange: 12 },
  forecast: { title: 'پیش‌بینی جریان نقدی', chartType: 'line', defaultRange: 12 },
  pnl: { title: 'سود و زیان ماهانه', chartType: 'bar', defaultRange: 12 },
  waterfall: { title: 'آبشاری سود و زیان ۱۲ ماه', chartType: 'bar', defaultRange: 12 },
  seasonality: { title: 'فصلی‌بودن فروش', chartType: 'radial', defaultRange: 12 },
  cohorts: { title: 'نگهداشت مشتریان هم‌گروهی', chartType: 'bar', defaultRange: 12 },
  funnel: { title: 'قیف چرخه فاکتور', chartType: 'bar', defaultRange: 12 },
  treemap: { title: 'نقشه درختی هزینه‌ها', chartType: 'radial', defaultRange: 12 },
  scatter: { title: 'پراکندگی مبلغ × روز وصول', chartType: 'line', defaultRange: 12 },
  gauge: { title: 'گیج تحقق هدف ماه', chartType: 'radial', defaultRange: 12 },
  money_flow: { title: 'نقشه جریان پول', chartType: 'area', defaultRange: 12 },
  customer_matrix: { title: 'ماتریس ارزش مشتری', chartType: 'line', defaultRange: 12 },
  revenue_mix: { title: 'ترکیب وصول ماهانه', chartType: 'area', defaultRange: 12 },
  activity_calendar: { title: 'تقویم فعالیت', chartType: 'bar', defaultRange: 12 },
  ensemble: { title: 'پیش‌بینی اجتماع سه‌مدله', chartType: 'line', defaultRange: 12 },
  yoy_cumulative: { title: 'تجمعی ۱۲ ماه در برابر سال قبل', chartType: 'area', defaultRange: 12 },
  invoice_histogram: { title: 'توزیع مبالغ فاکتورها', chartType: 'bar', defaultRange: 12 },
}

export const AI_CHART_SUGGESTIONS = [
  'روند درآمد ۱۲ ماه اخیر',
  'ترکیب وضعیت فاکتورها',
  'مشتریان برتر بر اساس پرداخت',
  'سهم هزینه‌ها بر اساس دسته',
  'سنی مطالبات معوق',
  'مالیات ارزش افزوده ۱۲ ماه',
  'پیش‌بینی جریان نقدی',
  'سود و زیان ۱۲ ماه',
  'آبشاری سود و زیان',
  'فصلی‌بودن فروش',
  'نگهداشت مشتریان',
  'قیف چرخه فاکتور',
  'نقشه درختی هزینه‌ها',
  'پراکندگی مبلغ و روز وصول',
  'گیج تحقق هدف ماه',
  'نقشه جریان پول',
  'ماتریس ارزش مشتری',
  'ترکیب وصول ماهانه',
  'تقویم فعالیت',
  'پیش‌بینی اجتماع',
  'تجمعی سال قبل',
  'توزیع مبالغ فاکتورها',
]

// ─── نرمال‌سازی متن فارسی — ارقام، ی/ک عربی، نیم‌فاصله ───
function normalizeFa(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

type ParsedSpec = { view: AiChartView; range: 6 | 12; matched: boolean }

// ─── موتور قواعد قطعی — همیشه در دسترس، هیچ وابستگی خارجی ───
function parseByRules(rawQuery: string): ParsedSpec {
  const q = normalizeFa(rawQuery)
  // تشخیص بازه — «۱۲ ماه»، «یک سال»، «سال گذشته»، «۶ ماه»، «شش ماه»، «نیم سال»
  let range: 6 | 12 | null = null
  if (/12\s*ماه|یک سال|سال گذشته|سال اخیر|سالانه/.test(q)) range = 12
  else if (/6\s*ماه|شش ماه|نیم سال|نیمسال/.test(q)) range = 6

  // تشخیص نمای چارت — ترتیب از اختصاصی‌ترین به عمومی‌ترین
  let view: AiChartView | null = null
  if (/هیستوگرام|توزیع مبلغ|توزیع فاکتور/.test(q)) view = 'invoice_histogram'
  else if (/تجمعی|سال قبل|rolling|yoy/.test(q)) view = 'yoy_cumulative'
  else if (/اجتماع|سه مدل|سه‌مدله|خطای آزمون|mape/.test(q)) view = 'ensemble'
  else if (/تقویم|کالندر|روزهای ماه/.test(q)) view = 'activity_calendar'
  else if (/ماتریس|ربع|quadrant|جریان مشتری/.test(q)) view = 'customer_matrix'
  else if (/جریان پول|سانکی|sankey|مسیر پول/.test(q)) view = 'money_flow'
  else if (/ترکیب وصول|در انتظار وصول|وصول ماهانه/.test(q)) view = 'revenue_mix'
  else if (/گیج|هدف ماه|تحقق هدف/.test(q)) view = 'gauge'
  else if (/پراکندگی|پخش|همبستگی|مبلغ.*روز|روز.*وصول|اسکاتر/.test(q)) view = 'scatter'
  else if (/درختی|تری‌مپ|treemap|نقشه هزینه/.test(q)) view = 'treemap'
  else if (/قیف|فانل|چرخه فاکتور|مسیر پرداخت/.test(q)) view = 'funnel'
  else if (/هم‌?گروه|نگهداشت|کوهورت|بازگشت مشتری/.test(q)) view = 'cohorts'
  else if (/فصلی|فصل|فصلی‌بودن|رادار/.test(q)) view = 'seasonality'
  else if (/آبشاری|آبشار|waterfall/.test(q)) view = 'waterfall'
  else if (/سود|زیان/.test(q)) view = 'pnl'
  else if (/پیش بینی|نقدینگی|جریان نقد|فلوی نقد/.test(q)) view = 'forecast'
  else if (/مالیات|ارزش افزوده/.test(q)) view = 'vat_trend'
  else if (/سنی|معوق|سررسید|مطالبات/.test(q)) view = 'aging'
  else if (/هزینه/.test(q)) view = 'expense_mix'
  else if (/مشتری برتر|مشتریان برتر|بهترین مشتری|بیشترین پرداخت|رتبه مشتری/.test(q)) view = 'top_customers'
  else if (/ترکیب وضعیت|وضعیت فاکتور|وضعیت ها|سهم فاکتور|دونات/.test(q)) view = 'status_mix'
  else if (/روزانه|نبض|فعالیت/.test(q)) view = 'daily_activity'
  else if (/روند|درآمد|فروش|پرداخت|صادرشده/.test(q)) view = 'revenue_trend'

  if (view === null) return { view: 'revenue_trend', range: 6, matched: false }
  return { view, range: range ?? CANONICAL[view].defaultRange, matched: true }
}

function buildSpec(view: AiChartView, range: 6 | 12, title: string | null, narration: string | null, source: 'ai' | 'rules', matched: boolean): AiChartSpec {
  const canon = CANONICAL[view]
  const safeTitle = title && title.trim() && title.trim().length <= 60 ? title.trim() : canon.title
  const interpretation = matched
    ? `چارت «${safeTitle}» با بازه ${range === 6 ? '۶' : '۱۲'} ماهه ${source === 'ai' ? 'بر اساس درخواست شما' : 'موتور قواعدی'} ساخته شد.`
    : 'دستور دقیق فهمیده نشد؛ نمودار پیش‌فرض «روند درآمد» نمایش داده می‌شود — می‌توانید از پیشنهادهای آماده استفاده کنید.'
  const safeNarration = narration && narration.trim() && narration.trim().length <= 160 ? narration.trim() : null
  return { view, chartType: canon.chartType, range, title: safeTitle, narration: safeNarration, interpretation, source }
}

// ─── طبقه‌بند مدل زبانی — خروجی JSON سخت‌گیرانه اعتبارسنجی می‌شود ───
type AIResponse = { choices?: { message?: { content?: string } }[] }

async function classifyWithAi(query: string): Promise<AiChartSpec> {
  const zai = await ZAI.create()
  const task = zai.chat.completions.create({
    messages: [
      {
        role: 'assistant',
        content:
          'تو دسته‌بند نمودار سامانه حسابداری «کاره» هستی. کاربر فارسی می‌پرسد و تو فقط JSON معتبر برمی‌گردانی؛ بدون توضیح اضافه، بدون markdown و بدون backtick.',
      },
      {
        role: 'user',
        content: [
          `درخواست کاربر: «${query}»`,
          '',
          'فقط یکی از نماهای زیر را انتخاب کن:',
          '- revenue_trend: روند ماهانه صادرشده/پرداخت‌شده (روند درآمد، فروش، پرداخت‌ها)',
          '- daily_activity: فعالیت روزانه ۳۰ روز اخیر (نبض روزانه، کارهای هر روز)',
          '- status_mix: ترکیب وضعیت فاکتورها (دونات وضعیت، سهم هر وضعیت)',
          '- top_customers: مشتریان برتر بر اساس جمع پرداخت',
          '- expense_mix: ترکیب هزینه‌ها بر اساس دسته',
          '- aging: سنی مطالبات معوق (فاکتورهای پرداخت‌نشده بر اساس روزهای گذشته از سررسید)',
          '- vat_trend: مالیات ارزش افزوده ماهانه',
          '- forecast: پیش‌بینی جریان نقدی سه‌سناریویی',
          '- pnl: سود و زیان ماهانه (درآمد منهای هزینه)',
          '- waterfall: آبشاری سود و زیان ۱۲ ماه (درآمد تا هزینه‌ها تا سود خالص)',
          '- seasonality: فصلی‌بودن فروش بر ماه‌های شمسی (رادار ۱۲ ماهه)',
          '- cohorts: نگهداشت مشتریان هم‌گروهی (بازگشت مشتریان در ماه‌های بعد)',
          '- funnel: قیف چرخه فاکتور (مسیر پیش‌نویس تا صدور تا ارسال تا پرداخت)',
          '- treemap: نقشه درختی هزینه‌ها (سهم بصری هر دسته هزینه)',
          '- scatter: پراکندگی مبلغ فاکتور × روز وصول (الگوی سرعت وصول)',
          '- gauge: گیج تحقق هدف ماهانه درآمد',
          '- money_flow: نقشه جریان پول (درآمد تا دسته‌های هزینه تا سود خالص — Sankey)',
          '- customer_matrix: ماتریس ارزش مشتری (چهار ربع قهرمان/نوظهور/نیازمند توجه/خفته)',
          '- revenue_mix: ترکیب وصول ماهانه (پرداخت‌شده در برابر در انتظار وصول)',
          '- activity_calendar: تقویم فعالیت ماهانه (نقشه حرارتی روزها)',
          '- ensemble: پیش‌بینی اجتماع سه‌مدله با آزمون پیوسته و باند اطمینان',
          '- yoy_cumulative: تجمعی دوازده‌ماهه در برابر دوره هم‌طول سال قبل',
          '- invoice_histogram: هیستوگرام توزیع مبالغ فاکتورهای پرداخت‌شده',
          '',
          'خروجی دقیقاً این JSON باشد:',
          '{"view":"...","range":6,"title":"...","narration":"..."}',
          'شرایط: view فقط یکی از نماهای بالا؛ range فقط ۶ یا ۱۲ ماه (اگر کاربر بازه نگفته، ۱۲)؛ title کوتاه فارسی حداکثر ۶۰ نویسه؛ narration یک جمله کوتاه فارسی درباره چیزی که این نمودار نشان می‌دهد. اگر مطمئن نیستی، revenue_trend بده.',
        ].join('\n'),
      },
    ],
    thinking: { type: 'disabled' },
  }) as Promise<AIResponse>

  const timeout = new Promise<never>((_, reject) => {
    const t = setTimeout(() => reject(new Error('AI_TIMEOUT')), AI_TIMEOUT_MS)
    if (typeof t === 'object' && t !== null && 'unref' in t) (t as { unref: () => void }).unref()
  })

  const res = await Promise.race([task, timeout])
  const content = res?.choices?.[0]?.message?.content ?? ''
  if (!content) throw new Error('EMPTY_AI_RESPONSE')
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('NO_JSON_IN_RESPONSE')
  const parsed = JSON.parse(content.slice(start, end + 1)) as { view?: unknown; range?: unknown; title?: unknown; narration?: unknown }
  // whitelist سخت — هر مقدار نامعتبر یعنی شکست و رفتن به فالبک قواعدی
  if (typeof parsed.view !== 'string' || !VIEWS.includes(parsed.view as AiChartView)) throw new Error('INVALID_VIEW')
  const range: 6 | 12 = parsed.range === 6 || parsed.range === '6' ? 6 : 12
  const title = typeof parsed.title === 'string' ? parsed.title : null
  const narration = typeof parsed.narration === 'string' ? parsed.narration : null
  return buildSpec(parsed.view as AiChartView, range, title, narration, 'ai', true)
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req)

    const body = await readJson<{ query?: unknown }>(req)
    const rawQuery = typeof body.query === 'string' ? body.query.trim() : ''
    if (!rawQuery || rawQuery.length > MAX_QUERY_LEN) {
      throw new ApiError('متن درخواست باید بین ۱ تا ۳۰۰ نویسه باشد', 400, 'BAD_QUERY')
    }

    // محدودیت نرخ فقط درخواست‌های معتبر را می‌شمارد — مسیر پرهزینه (مدل زبانی) محافظت می‌شود
    const limit = rateLimit(`ai-chart:${org.id}`, RATE_LIMIT, 60_000)
    if (!limit.allowed) {
      throw new ApiError('درخواست‌های چارت‌ساز بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید', 429, 'RATE_LIMITED')
    }

    // حالت قطعی — پیشوند «قواعدی:» مدل زبانی را دور می‌زند
    const forceRules = rawQuery.startsWith('قواعدی:')
    const query = forceRules ? rawQuery.slice('قواعدی:'.length).trim() : rawQuery

    let spec: AiChartSpec
    if (forceRules) {
      const parsed = parseByRules(query)
      spec = buildSpec(parsed.view, parsed.range, null, null, 'rules', parsed.matched)
    } else {
      const parsed = parseByRules(query)
      try {
        // مدل زبانی اول؛ هر خطا یا پاسخ نامعتبر → قواعد قطعی
        spec = await classifyWithAi(query)
      } catch (error) {
        console.error('[ai-chart] AI classification failed — fallback to rules:', error)
        spec = buildSpec(parsed.view, parsed.range, null, null, 'rules', parsed.matched)
      }
    }

    void logEvent('ai_chart_built', org.id, user.id, { view: spec.view, source: spec.source, range: spec.range })

    return jsonOk({ spec, suggestions: AI_CHART_SUGGESTIONS })
  })
}
