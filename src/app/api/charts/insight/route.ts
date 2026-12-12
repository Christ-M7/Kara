import { type NextRequest } from 'next/server'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'
import { logEvent } from '@/lib/audit'
import { zScoreFlags, linearForecast } from '@/lib/smart'
import ZAI from 'z-ai-web-dev-sdk'

/*
  تحلیل هوشمند هر چارت (نسخه ۹.۰) — روایت فارسی از داده چارت نمایش‌داده‌شده
  امنیت: کلاینت فقط «عکس برداری» سبک داده (برچسب + سری عددی + KPI) می‌فرستد؛
  هیچ رشته‌ای اجرا یا ذخیره نمی‌شود و فقط متن خروجی مدل به کاربر برمی‌گردد.
  ورودی سخت‌گیرانه اعتبارسنجی می‌شود (ابعاد و دامنه اعداد)؛ خروجی JSON مدل
  فقط به‌عنوان متن نمایشی استفاده می‌شود. هر خطا → موتور قواعد قطعی فارسی —
  این endpoint هرگز 5xx نمی‌دهد.
*/

const AI_TIMEOUT_MS = 8_000
const MAX_LABELS = 24
const MAX_SERIES = 6
const MAX_KPI_KEYS = 12
const RATE_LIMIT = 10 // هر سازمان: ۱۰ درخواست تحلیل در دقیقه

const VIEWS = [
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
  // نسخه ۱۱.۰ — نسل چهارم چارت هوشمند
  'money_flow',
  'customer_matrix',
  'revenue_mix',
  'activity_calendar',
  // نسخه ۱۵.۰ — همگام‌سازی با استودیو ۳۳ نما: نسل‌های سوم تا هشتم نیز تحلیل هوشمند می‌پذیرند
  'funnel',
  'treemap',
  'scatter',
  'gauge',
  'ensemble',
  'yoy_cumulative',
  'invoice_histogram',
  'root_cause',
  'payment_latency',
  'velocity_trend',
  'customer_bump',
  'expense_forecast',
  'cash_runway',
  'expected_cash',
  'quote_conversion',
  'payment_rhythm',
  'growth_decomposition',
  // نسخه ۱۶.۰ — نسل نهم چارت هوشمند
  'revenue_concentration',
  'vat_forecast',
  'weekday_rhythm',
  'cheque_risk',
] as const
type InsightView = (typeof VIEWS)[number]

type Snapshot = {
  labels?: string[]
  series?: { name?: unknown; values?: unknown[] }[]
  kpis?: Record<string, unknown>
}

type ValidSnapshot = {
  labels: string[]
  series: { name: string; values: (number | null)[] }[]
  kpis: Record<string, number | null>
}

// ─── اعتبارسنجی سخت‌گیرانه عکس داده — هر انحراف ابعاد → 400 ───
function validateSnapshot(raw: Snapshot): ValidSnapshot {
  // ابعاد بیش از حد → رد صریح (نه برش) — باگ کلاینت نباید بی‌صدا کوتاه شود
  if (Array.isArray(raw.labels) && raw.labels.length > MAX_LABELS) {
    throw new ApiError('تعداد برچسب‌ها بیش از حد مجاز است', 400, 'SNAPSHOT_TOO_LARGE')
  }
  if (Array.isArray(raw.series) && raw.series.length > MAX_SERIES) {
    throw new ApiError('تعداد سری‌ها بیش از حد مجاز است', 400, 'SNAPSHOT_TOO_LARGE')
  }

  const labels = Array.isArray(raw.labels)
    ? raw.labels.filter((l): l is string => typeof l === 'string' && l.length <= 40).slice(0, MAX_LABELS)
    : []

  const series: ValidSnapshot['series'] = []
  if (Array.isArray(raw.series)) {
    for (const s of raw.series.slice(0, MAX_SERIES)) {
      if (!s || typeof s !== 'object') continue
      if (Array.isArray(s.values) && s.values.length > MAX_LABELS) {
        throw new ApiError('طول سری داده بیش از حد مجاز است', 400, 'SNAPSHOT_TOO_LARGE')
      }
      const name = typeof s.name === 'string' && s.name.trim() && s.name.length <= 40 ? s.name.trim() : 'سری'
      const values = Array.isArray(s.values)
        ? s.values
            .slice(0, MAX_LABELS)
            .map((v): number | null => {
              if (v === null || v === undefined || v === '') return null
              const n = Number(v)
              return Number.isFinite(n) && n >= -1e15 && n <= 1e15 ? n : null
            })
        : []
      series.push({ name, values })
    }
  }

  const kpis: Record<string, number | null> = {}
  if (raw.kpis && typeof raw.kpis === 'object' && !Array.isArray(raw.kpis)) {
    for (const [k, v] of Object.entries(raw.kpis).slice(0, MAX_KPI_KEYS)) {
      if (typeof k !== 'string' || k.length > 40) continue
      if (v === null || v === undefined) {
        kpis[k] = null
        continue
      }
      const n = Number(v)
      kpis[k] = Number.isFinite(n) && n >= -1e15 && n <= 1e15 ? n : null
    }
  }

  if (series.length === 0 && Object.keys(kpis).length === 0) {
    throw new ApiError('داده چارت برای تحلیل کافی نیست', 400, 'EMPTY_SNAPSHOT')
  }
  return { labels, series, kpis }
}

// فشرده‌سازی اعداد برای پرامپت — اعداد درشت به میلیون/هزار تا خوانا شود
function faNum(v: number): string {
  if (Math.abs(v) >= 1e9) return `${(v / 1e9).toFixed(1)} میلیارد`
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1)} میلیون`
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(1)} هزار`
  return String(Math.round(v))
}

// ─── موتور قواعد قطعی — تحلیل آماری محض + متن فارسی (همیشه در دسترس) ───
function rulesNarrative(snap: ValidSnapshot): string {
  const parts: string[] = []
  const primary = snap.series[0]
  const vals = primary?.values.filter((v): v is number => v !== null) ?? []

  if (primary && vals.length >= 2) {
    const sum = vals.reduce((a, v) => a + v, 0)
    const avg = sum / vals.length
    const half = Math.floor(vals.length / 2)
    const firstHalf = vals.slice(0, half).reduce((a, v) => a + v, 0)
    const secondHalf = vals.slice(half).reduce((a, v) => a + v, 0)
    const trendUp = secondHalf >= firstHalf
    const bestIdx = primary.values.reduce<number | null>((bi, v, i) => (v === null ? bi : bi === null || v > (primary.values[bi] ?? 0) ? i : bi), null)
    const bestLabel = bestIdx !== null ? snap.labels[bestIdx] ?? '' : ''
    const bestVal = bestIdx !== null ? primary.values[bestIdx] : null
    parts.push(
      `میانگین ${primary.name} در ${vals.length.toLocaleString('fa-IR')} دوره ${faNum(avg)} است${
        bestLabel && bestVal !== null && bestVal > 0 ? ` و بیشترین مقدار در «${bestLabel}» با ${faNum(bestVal)} ثبت شده` : ''
      }.`,
    )
    parts.push(
      trendUp
        ? 'روند در نیمه اخیر دوره صعودی است — ریتم فعلی پایدار است.'
        : 'روند در نیمه اخیر دوره نزولی است — بررسی عوامل افت و تقویت پیگیری توصیه می‌شود.',
    )
    // ناهنجاری آماری — z-score روی سری اصلی
    const anomalies = zScoreFlags(primary.values.map((v) => v ?? 0))
    if (anomalies.length > 0) {
      const a = anomalies[0]
      const label = snap.labels[a.index] ?? `نقطه ${a.index + 1}`
      parts.push(
        a.kind === 'spike'
          ? `نقطه «${label}» یک جهش غیرعادی (z=${a.z.toLocaleString('fa-IR')}) نشان می‌دهد — اگر علت مشخصی ندارد، داده را بازبینی کنید.`
          : `نقطه «${label}» افت غیرعادی (z=${a.z.toLocaleString('fa-IR')}) دارد — بررسی رخدادهای آن دوره توصیه می‌شود.`,
      )
    }
    // پیش‌بینی خطی — اگر سری ماهانه کافی باشد
    const forecast = linearForecast(primary.values.map((v) => v ?? 0), 3)
    if (forecast && primary.values.length >= 4) {
      parts.push(`پیش‌بینی خطی سه دوره بعد: حدود ${faNum(forecast[0].value)}، ${faNum(forecast[1].value)} و ${faNum(forecast[2].value)}.`)
    }
  }

  // KPIهای کلیدی — فقط دو مورد اول با مقدار معتبر
  const kpiEntries = Object.entries(snap.kpis).filter(([, v]) => v !== null && v !== undefined) as [string, number][]
  if (kpiEntries.length > 0 && parts.length < 3) {
    parts.push(`${kpiEntries[0][0]}: ${faNum(kpiEntries[0][1])}.`)
  }

  if (parts.length === 0) return 'داده کافی برای تحلیل معنادار وجود ندارد — با ثبت فاکتورها و هزینه‌ها، تحلیل‌ها هوشمندتر می‌شوند.'
  return parts.slice(0, 4).join(' ')
}

// ─── مسیر مدل زبانی — خروجی فقط متن نمایشی ───
type AIResponse = { choices?: { message?: { content?: string } }[] }

async function aiNarrative(view: InsightView, snap: ValidSnapshot): Promise<string> {
  const compact = {
    labels: snap.labels,
    series: snap.series.map((s) => ({ name: s.name, values: s.values })),
    kpis: snap.kpis,
  }
  const zai = await ZAI.create()
  const task = zai.chat.completions.create({
    messages: [
      {
        role: 'assistant',
        content:
          'تو تحلیلگر مالی سامانه «کارا» هستی و برای صاحبان کسب‌وکار کوچک ایرانی روایت فارسی ساده می‌نویسی. فقط متن فارسی بده؛ بدون markdown، بدون backtick، بدون شماره‌گذاری. حداکثر ۳ جمله کوتاه و عملی.',
      },
      {
        role: 'user',
        content: [
          `داده چارت (نوع: ${view}):`,
          JSON.stringify(compact),
          '',
          'درباره این داده یک تحلیل کوتاه فارسی بنویس: روند کلی، نکته غیرعادی یا شاخص مهم، و یک پیشنهاد عملی. اعداد را خوانا بنویس (میلیون/هزار).',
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
  const content = res?.choices?.[0]?.message?.content?.trim() ?? ''
  if (!content || content.length > 1200) throw new Error('INVALID_AI_TEXT')
  return content
}

type Body = { view?: unknown; snapshot?: unknown }

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req)

    const body = await readJson<Body>(req)
    const view = String(body.view ?? '') as InsightView
    if (!VIEWS.includes(view)) {
      throw new ApiError('نوع چارت نامعتبر است', 400, 'BAD_VIEW')
    }
    if (!body.snapshot || typeof body.snapshot !== 'object' || Array.isArray(body.snapshot)) {
      throw new ApiError('عکس داده چارت نامعتبر است', 400, 'BAD_SNAPSHOT')
    }
    const snap = validateSnapshot(body.snapshot as Snapshot)

    // محدودیت نرخ فقط روی درخواست معتبر — مسیر پرهزینه محافظت می‌شود
    const limit = rateLimit(`chart-insight:${org.id}`, RATE_LIMIT, 60_000)
    if (!limit.allowed) {
      throw new ApiError('درخواست‌های تحلیل بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید', 429, 'RATE_LIMITED')
    }

    let text: string
    let source: 'ai' | 'rules'
    try {
      text = await aiNarrative(view, snap)
      source = 'ai'
    } catch (error) {
      console.error('[chart-insight] AI narrative failed — fallback to rules:', error)
      text = rulesNarrative(snap)
      source = 'rules'
    }

    void logEvent('chart_insight_built', org.id, user.id, { view, source })

    return jsonOk({ text, source })
  })
}
