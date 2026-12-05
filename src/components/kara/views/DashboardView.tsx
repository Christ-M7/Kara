'use client'

import { useCallback, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman } from '@/lib/money'
import { INVOICE_STATUS, ORG_ROLES, SUB_STATUS } from '@/lib/labels'
import {
  type DashboardCharts,
  type DashboardData,
  type Insight,
  type InsightsResponse,
  type Me,
} from '@/lib/types'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { type LucideIcon } from 'lucide-react'
import {
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock3,
  FileText,
  ListChecks,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import { GradientIcon, StatusBadge } from '../bits'
import { toast } from 'sonner'

// پاسخ ترکیبی داشبورد: فیلدهای اصلی + داده نمودارها
type DashboardResponse = DashboardData & DashboardCharts

// ─── انواع پیش‌بینی جریان نقدی و گزارش سنی مطالبات (دلتا ۳.۵) ───
type ForecastResponse = {
  metrics: {
    paidRevenue30d: number
    runRate30: number
    avgDaysToPay: number | null
    receivablesTotal: number
    receivablesCount: number
    overdueTotal: number
    overdueCount: number
  }
  scenarios: { horizon: number; pessimistic: number; expected: number; optimistic: number }[]
  narrative: string[]
}
type AgingResponse = {
  totals: { current: number; d1_30: number; d31_60: number; d61_90: number; d90plus: number }
  grandTotal: number
  invoicesCount: number
  customers: { customerId: string; customerName: string; buckets: { current: number; d1_30: number; d31_60: number; d61_90: number; d90plus: number }; total: number }[]
}

// ─── پالت نمودارها — برند آرورا (بنفش/فوشیا) + زمردی برای پول ───
const CHART = { violet: '#a855f7', fuchsia: '#d946ef', emerald: '#10b981', zinc: '#a1a1aa' } as const
const STATUS_COLORS: Record<string, string> = {
  DRAFT: CHART.zinc,
  ISSUED: CHART.fuchsia,
  SENT: CHART.violet,
  PAID: CHART.emerald,
}
// نقطه رنگی بینش‌ها بر اساس لحن
const TONE_DOT: Record<Insight['tone'], string> = {
  positive: 'bg-emerald-500',
  warning: 'bg-amber-500',
  info: 'bg-fuchsia-500',
}

// فرمت اعداد فارسی — عادی و فشرده برای محورها
const faNum = (v: number) => v.toLocaleString('fa-IR')
const compactFmt = new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 })
const compactFa = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? compactFmt.format(n) : String(v ?? '')
}

// Tooltip سفارشی ساده — div با جهت RTL
type TooltipItem = { name?: unknown; value?: unknown; color?: string }

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: TooltipItem[]; label?: unknown }) {
  if (!active || !payload || payload.length === 0) return null
  return (
    <div dir="rtl" className="rounded-xl border bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="mb-1.5 font-semibold">{typeof label === 'string' ? label : ''}</p>
      <div className="space-y-1">
        {payload.map((p, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
            <span className="text-muted-foreground">{typeof p.name === 'string' ? p.name : ''}:</span>
            <span className="font-medium">{compactFa(p.value)} تومان</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// کارت KPI با آیکون گرادیانی — کل کارت قابل کلیک به نمای مقصد
function KpiCard({
  icon,
  tone,
  label,
  delay,
  onClick,
  children,
}: {
  icon: LucideIcon
  tone: 'brand' | 'emerald' | 'amber' | 'rose'
  label: string
  delay: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Card className="card-hover cursor-pointer animate-fade-up" style={{ animationDelay: delay }} onClick={onClick}>
      <CardContent className="p-4">
        <div className="flex items-center gap-2.5">
          <GradientIcon icon={icon} tone={tone} />
          <span className="text-sm font-medium text-muted-foreground">{label}</span>
        </div>
        <p className="mt-3 text-lg font-bold md:text-xl">{children}</p>
      </CardContent>
    </Card>
  )
}

// داشبورد سازمان: هیرو + KPI + نمودارها + دستیار هوشمند + چک‌لیست فعال‌سازی
export function DashboardView({ me, onNavigate }: { me: Me; onNavigate: (key: string) => void }) {
  const [data, setData] = useState<DashboardResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [insights, setInsights] = useState<Insight[] | null>(null)
  const [insightsSource, setInsightsSource] = useState<'ai' | 'heuristic' | null>(null)
  const [insightsLoading, setInsightsLoading] = useState(true)
  const [insightsError, setInsightsError] = useState(false)
  const [todayFa, setTodayFa] = useState('')
  const [forecast, setForecast] = useState<ForecastResponse | null>(null)
  const [aging, setAging] = useState<AgingResponse | null>(null)

  const org = me.org!
  const sub = org.subscription
  const subStatus = sub?.status ?? 'SUSPENDED'
  const quota = sub?.features.maxInvoicesPerMonth ?? null
  const usedThisMonth = data?.invoicesThisMonth ?? 0
  // درصد مصرف سهمیه — محدود به ۱۰۰ برای Progress
  const quotaPct = quota !== null && quota > 0 ? Math.min(100, Math.round((usedThisMonth / quota) * 100)) : 0

  useEffect(() => {
    let cancelled = false
    api.get<DashboardResponse>('/api/dashboard')
      .then((d) => {
        if (!cancelled) setData(d)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      })
    return () => {
      cancelled = true
    }
  }, [])

  // تاریخ امروز پس از mount — جلوگیری از ناسازگاری hydrate سرور/کلاینت
  useEffect(() => {
    setTodayFa(
      new Date().toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    )
  }, [])

  // پیش‌بینی جریان نقدی + گزارش سنی مطالبات (دلتا ۳.۵) — بارگذاری موازی
  useEffect(() => {
    let cancelled = false
    api.get<ForecastResponse>('/api/dashboard/forecast')
      .then((d) => {
        if (!cancelled) setForecast(d)
      })
      .catch(() => {
        /* کارت پیش‌بینی غیرحیاتی است — بی‌صدا خالی می‌ماند */
      })
    api.get<AgingResponse>('/api/reports/aging')
      .then((d) => {
        if (!cancelled) setAging(d)
      })
      .catch(() => {
        /* کارت گزارش سنی غیرحیاتی است */
      })
    return () => {
      cancelled = true
    }
  }, [])

  // دستیار هوشمند: GET در لود اول، POST برای تحلیل مجدد
  const loadInsights = useCallback(async (refresh: boolean) => {
    setInsightsLoading(true)
    setInsightsError(false)
    try {
      const res = refresh
        ? await api.post<InsightsResponse>('/api/dashboard/insights')
        : await api.get<InsightsResponse>('/api/dashboard/insights')
      setInsights(res.insights)
      setInsightsSource(res.source)
    } catch (e) {
      setInsightsError(true)
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setInsightsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadInsights(false)
  }, [loadInsights])

  // چک‌لیست فعال‌سازی — منطق فعلی حفظ شده است
  const checklist: { done: boolean; label: string; hint: string; view: string }[] = [
    { done: (data?.customersCount ?? 0) > 0, label: 'ثبت اولین مشتری', hint: 'مشتریان را در CRM ثبت کنید', view: 'customers' },
    { done: (data?.invoicesThisMonth ?? 0) > 0 || (data?.invoicesTotal ?? 0) > 0, label: 'صدور اولین فاکتور', hint: 'فاکتور پیش‌نویس بسازید و صادر کنید', view: 'invoices' },
    { done: (data?.moadianSent ?? 0) > 0, label: 'ارسال فاکتور به سامانه مؤدیان', hint: 'از پنل پایه یا حرفه‌ای', view: 'invoices' },
    { done: data?.hasTopupEver ?? false, label: 'شارژ کیف پول', hint: 'برای تمدید خودکار اشتراک', view: 'wallet' },
    { done: (data?.membersCount ?? 0) > 1, label: 'دعوت همکار', hint: 'عضو دوم تیم را اضافه کنید', view: 'team' },
  ]
  const doneCount = checklist.filter((c) => c.done).length

  const statusData = data?.statusCounts ?? []
  const totalInvoices = statusData.reduce((acc, s) => acc + s.count, 0)
  const revenueSeries = data?.revenueSeries ?? []

  return (
    <div className="space-y-6">
      {/* صحنه آرورا — هاله پس‌زمینه مختص این نما */}
      <div className="aurora" aria-hidden />

      {error ? (
        <Card className="border-rose-200 dark:border-rose-500/30">
          <CardContent className="p-4 text-sm text-rose-700 dark:text-rose-400">{error}</CardContent>
        </Card>
      ) : null}

      {/* هیرو — سلام و وضعیت اشتراک */}
      <Card className="gradient-border animate-fade-up">
        <CardContent className="flex flex-col gap-5 p-6 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold md:text-2xl">
              سلام، <span className="text-gradient-brand">{me.user.name ?? me.user.phone}</span>
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {todayFa ? `${todayFa} — ` : ''}نقش شما در «{org.name}»: {ORG_ROLES[org.role] ?? org.role}
            </p>
            {quota !== null && quota > 0 ? (
              <div className="mt-4 max-w-sm space-y-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>مصرف سهمیه فاکتور این ماه</span>
                  <span className="font-medium text-foreground">
                    {faNum(usedThisMonth)} از {faNum(quota)}
                  </span>
                </div>
                <Progress
                  value={quotaPct}
                  className="h-2 [&>div]:bg-linear-to-l [&>div]:from-violet-500 [&>div]:to-fuchsia-500"
                  aria-label="مصرف سهمیه فاکتور این ماه"
                />
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-col gap-2 rounded-xl border bg-muted/40 px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-bold">{sub?.planName ?? 'بدون پلن'}</span>
              <StatusBadge status={subStatus} label={SUB_STATUS[subStatus]} />
            </div>
            <p className="text-xs text-muted-foreground">
              {sub ? `تمدید: ${new Date(sub.periodEnd).toLocaleDateString('fa-IR')}` : 'برای فعال‌سازی امکانات، پلن را انتخاب کنید'}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* کارت‌های KPI */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard icon={Wallet} tone="emerald" label="موجودی کیف پول" delay="60ms" onClick={() => onNavigate('wallet')}>
          {formatToman(data?.walletBalance ?? org.walletBalance)}
          <span className="ms-1 text-xs font-normal text-muted-foreground">تومان</span>
        </KpiCard>
        <KpiCard icon={FileText} tone="brand" label="فاکتور این ماه" delay="120ms" onClick={() => onNavigate('invoices')}>
          {faNum(usedThisMonth)}
          <span className="ms-1 text-xs font-normal text-muted-foreground">
            {quota === null ? 'نامحدود' : quota > 0 ? `از ${faNum(quota)}` : 'سقف پلن'}
          </span>
        </KpiCard>
        <KpiCard icon={Users} tone="amber" label="مشتریان" delay="180ms" onClick={() => onNavigate('customers')}>
          {faNum(data?.customersCount ?? 0)}
          <span className="ms-1 text-xs font-normal text-muted-foreground">مشتری ثبت‌شده</span>
        </KpiCard>
        <KpiCard icon={Send} tone="brand" label="ارسال به مؤدیان" delay="240ms" onClick={() => onNavigate('invoices')}>
          {faNum(data?.moadianSent ?? 0)}
          <span className="ms-1 text-xs font-normal text-muted-foreground">فاکتور ارسال‌شده</span>
        </KpiCard>
      </div>

      {/* نمودارها — روند درآمد + ترکیب وضعیت */}
      {data ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <Card className="animate-fade-up lg:col-span-3">
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2.5 text-base">
                <GradientIcon icon={TrendingUp} tone="brand" />
                <span>روند درآمد ۶ ماه اخیر</span>
                <span className="flex-1" />
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="h-2 w-2 rounded-full" style={{ background: CHART.violet }} aria-hidden />
                  صادرشده
                </span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="h-2 w-2 rounded-full" style={{ background: CHART.emerald }} aria-hidden />
                  پرداخت‌شده
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={revenueSeries} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gradIssued" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={CHART.violet} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={CHART.violet} stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gradPaid" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={CHART.emerald} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={CHART.emerald} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} reversed />
                  <YAxis
                    orientation="right"
                    width={48}
                    tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={compactFa}
                  />
                  <Tooltip
                    cursor={{ stroke: 'var(--border)' }}
                    content={(p) => <ChartTooltip active={p.active} payload={p.payload as TooltipItem[] | undefined} label={p.label} />}
                  />
                  <Area type="monotone" dataKey="issued" name="صادرشده" stroke={CHART.violet} strokeWidth={2} fill="url(#gradIssued)" />
                  <Area type="monotone" dataKey="paid" name="پرداخت‌شده" stroke={CHART.emerald} strokeWidth={2} fill="url(#gradPaid)" />
                </AreaChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card className="animate-fade-up lg:col-span-2">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <GradientIcon icon={FileText} tone="brand" />
                ترکیب وضعیت فاکتورها
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie
                    data={statusData}
                    dataKey="count"
                    nameKey="status"
                    innerRadius={55}
                    outerRadius={80}
                    paddingAngle={3}
                    strokeWidth={2}
                    stroke="var(--card)"
                  >
                    {statusData.map((s) => (
                      <Cell key={s.status} fill={STATUS_COLORS[s.status] ?? CHART.zinc} />
                    ))}
                  </Pie>
                  <text x="50%" y="45%" textAnchor="middle" dominantBaseline="central" fontSize={20} fontWeight={700} className="fill-foreground">
                    {faNum(totalInvoices)}
                  </text>
                  <text x="50%" y="59%" textAnchor="middle" dominantBaseline="central" fontSize={11} className="fill-muted-foreground">
                    کل فاکتورها
                  </text>
                </PieChart>
              </ResponsiveContainer>
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                {statusData.map((s) => (
                  <div key={s.status} className="flex items-center gap-2 text-xs">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STATUS_COLORS[s.status] ?? CHART.zinc }} aria-hidden />
                    <span className="flex-1 truncate text-muted-foreground">{INVOICE_STATUS[s.status] ?? s.status}</span>
                    <span className="font-medium">{faNum(s.count)}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      ) : !error ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <div className="h-72 animate-pulse rounded-xl border bg-card lg:col-span-3" />
          <div className="h-72 animate-pulse rounded-xl border bg-card lg:col-span-2" />
        </div>
      ) : null}

      {/* پیش‌بینی جریان نقدی + گزارش سنی مطالبات (دلتا ۳.۵) */}
      {forecast ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <Card className="animate-fade-up lg:col-span-3">
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2.5 text-base">
                <GradientIcon icon={CalendarClock} tone="emerald" />
                <span>پیش‌بینی جریان نقدی ۳۰ روز آینده</span>
                <span className="flex-1" />
                <span className="text-xs text-muted-foreground">ورودی روزانه فعلی: {formatToman(forecast.metrics.runRate30)} تومان</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              {/* سه سناریو — ترتیب همیشه صعودی بر اساس مدل قطعی */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  { key: 'pessimistic', label: 'بدبینانه', tone: 'text-rose-600 dark:text-rose-400' },
                  { key: 'expected', label: 'محتمل', tone: 'text-emerald-700 dark:text-emerald-400' },
                  { key: 'optimistic', label: 'خوش‌بینانه', tone: 'text-fuchsia-700 dark:text-fuchsia-400' },
                ].map((s) => {
                  const row = forecast.scenarios.find((x) => x.horizon === 30)
                  const value = row ? row[s.key as 'pessimistic' | 'expected' | 'optimistic'] : 0
                  return (
                    <div key={s.key} className="rounded-xl border p-3">
                      <p className={`text-xs font-medium ${s.tone}`}>{s.label}</p>
                      <p className="mt-1.5 text-lg font-extrabold">{formatToman(value)}</p>
                      <p className="text-[11px] text-muted-foreground">تومان ورودی مورد انتظار</p>
                    </div>
                  )
                })}
              </div>
              <ul className="mt-3 space-y-1.5">
                {forecast.narrative.map((line, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm leading-6 text-muted-foreground">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />
                    {line}
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11px] text-muted-foreground">
                <span>میانگین وصول: {forecast.metrics.avgDaysToPay !== null ? `${faNum(forecast.metrics.avgDaysToPay)} روز` : 'بدون سابقه'}</span>
                <span>مطالبات باز: {formatToman(forecast.metrics.receivablesTotal)} تومان ({faNum(forecast.metrics.receivablesCount)} فاکتور)</span>
                <span>معوق: {formatToman(forecast.metrics.overdueTotal)} تومان</span>
              </div>
            </CardContent>
          </Card>

          <Card className="animate-fade-up lg:col-span-2">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <GradientIcon icon={Clock3} tone="amber" />
                سنی مطالبات
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              {aging ? (
                <>
                  <div className="space-y-2">
                    {[
                      { key: 'current', label: 'جاری (سررسید نداده)', color: 'bg-emerald-500' },
                      { key: 'd1_30', label: '۱ تا ۳۰ روز معوق', color: 'bg-amber-500' },
                      { key: 'd31_60', label: '۳۱ تا ۶۰ روز معوق', color: 'bg-orange-500' },
                      { key: 'd61_90', label: '۶۱ تا ۹۰ روز معوق', color: 'bg-rose-400' },
                      { key: 'd90plus', label: 'بیش از ۹۰ روز معوق', color: 'bg-rose-600' },
                    ].map((b) => {
                      const value = aging.totals[b.key as keyof AgingResponse['totals']]
                      const pct = aging.grandTotal > 0 ? Math.round((value / aging.grandTotal) * 100) : 0
                      return (
                        <div key={b.key} className="flex items-center gap-2.5 text-xs">
                          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${b.color}`} aria-hidden />
                          <span className="w-36 shrink-0 text-muted-foreground">{b.label}</span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                            <div className={`h-full rounded-full ${b.color}`} style={{ width: `${pct}%` }} aria-hidden />
                          </div>
                          <span className="w-24 shrink-0 text-end font-medium">{formatToman(value)}</span>
                        </div>
                      )
                    })}
                  </div>
                  {aging.customers.length > 0 ? (
                    <div className="mt-3 border-t pt-3">
                      <p className="mb-1.5 text-xs font-medium text-muted-foreground">بزرگ‌ترین مطالبات باز:</p>
                      <div className="max-h-24 overflow-y-auto scroll-slim space-y-1">
                        {aging.customers.slice(0, 5).map((c) => (
                          <div key={c.customerId} className="flex items-center justify-between text-xs">
                            <span className="truncate">{c.customerName}</span>
                            <span className="shrink-0 font-medium">{formatToman(c.total)} تومان</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="h-32 animate-pulse rounded-xl bg-muted" />
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* دستیار هوشمند کارا */}
      <Card className="animate-fade-up">
        <CardHeader className="pb-3">
          <CardTitle className="flex flex-wrap items-center gap-2.5 text-base">
            <GradientIcon icon={Sparkles} tone="brand" />
            <span>دستیار هوشمند کارا</span>
            {insightsSource ? (
              <Badge
                variant="outline"
                className={
                  insightsSource === 'ai'
                    ? 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-400'
                    : 'border-zinc-500/30 bg-zinc-500/10 text-zinc-600 dark:text-zinc-400'
                }
              >
                {insightsSource === 'ai' ? 'تحلیل هوش مصنوعی' : 'حالت آفلاین هوشمند'}
              </Badge>
            ) : null}
            <span className="flex-1" />
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadInsights(true)}
              disabled={insightsLoading}
              className="shrink-0"
            >
              {insightsLoading ? (
                <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="me-1.5 h-4 w-4" aria-hidden />
              )}
              تحلیل مجدد
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {insightsLoading && insights === null ? (
            // اسکلت بارگذاری اولیه — سه ردیف
            [0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-muted" />)
          ) : insights && insights.length > 0 ? (
            insights.map((it, i) => (
              <div
                key={`${it.title}-${i}`}
                className="flex items-start gap-3 rounded-xl border bg-card p-3.5 animate-fade-up"
                style={{ animationDelay: `${i * 80}ms` }}
              >
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE_DOT[it.tone]}`} aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-bold">{it.title}</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">{it.body}</p>
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
              {insightsError ? 'دریافت تحلیل ناموفق بود؛ با دکمه «تحلیل مجدد» دوباره تلاش کنید.' : 'هنوز بینشی برای نمایش وجود ندارد.'}
            </div>
          )}
          <p className="px-1 text-[11px] text-muted-foreground">
            تحلیل‌ها پیشنهاد هوشمند هستند و جایگزین مشاوره مالی حرفه‌ای نیستند.
          </p>
        </CardContent>
      </Card>

      {/* چک‌لیست فعال‌سازی */}
      <Card className="animate-fade-up">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2.5 text-base">
            <GradientIcon icon={ListChecks} tone="brand" />
            چک‌لیست فعال‌سازی ({faNum(doneCount)} از {faNum(checklist.length)})
          </CardTitle>
          <Progress
            value={(doneCount / checklist.length) * 100}
            className="mt-2 h-2 [&>div]:bg-linear-to-l [&>div]:from-violet-500 [&>div]:to-fuchsia-500"
            aria-label="پیشرفت چک‌لیست فعال‌سازی"
          />
        </CardHeader>
        <CardContent className="space-y-1">
          {checklist.map((item) => (
            <button
              key={item.label}
              onClick={() => onNavigate(item.view)}
              className="flex w-full items-center gap-3 rounded-lg p-2.5 text-start transition-colors hover:bg-muted"
            >
              {item.done ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Circle className="h-5 w-5 shrink-0 text-muted-foreground" />
              )}
              <span className="flex-1">
                <span className={`block text-sm font-medium ${item.done ? 'text-muted-foreground line-through' : ''}`}>
                  {item.label}
                </span>
                <span className="block text-xs text-muted-foreground">{item.hint}</span>
              </span>
            </button>
          ))}
          <Separator className="my-2" />
          <p className="px-2 text-xs text-muted-foreground">
            سقف پلن فعلی: {quota === null ? 'فاکتور نامحدود' : `${faNum(quota)} فاکتور در ماه`} — ارتقا از بخش «اشتراک»
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
