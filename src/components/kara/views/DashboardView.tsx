'use client'

/*
  داشبورد سازمان — نسخه ۶.۰ «موتور بصری هوشمند»
  هیرو + KPI با اسپارک‌لاین + نمودارهای هوشمند تعاملی (روند/ترکیب/پیش‌بینی/سنی)
  + دستیار هوشمند + چک‌لیست فعال‌سازی.
  داده نمودارها از /api/reports/charts با یک فراخوانی تأمین می‌شود.
*/

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman } from '@/lib/money'
import { ORG_ROLES, SUB_STATUS } from '@/lib/labels'
import {
  type ChartDailyPoint,
  type ChartsResponse,
  type DashboardData,
  type Insight,
  type InsightsResponse,
  type Me,
} from '@/lib/types'
import { type LucideIcon } from 'lucide-react'
import {
  Activity,
  CalendarClock,
  ChartPie,
  CheckCircle2,
  Circle,
  Clock3,
  FileText,
  LineChart,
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
import { ChartCard, CHART, CountUp, faNum } from '../charts/kit'
import {
  DailyActivity,
  ForecastBand,
  KpiSparkline,
  RevenueTrend,
  StatusDonut,
  AgingBars,
} from '../charts/SmartCharts'
import { toast } from 'sonner'

// پاسخ ترکیبی داشبورد: فیلدهای اصلی + داده نمودارها (نسخه ۶.۰)
type DashboardResponse = DashboardData

// ─── پالت بینش‌ها ───
const TONE_DOT: Record<Insight['tone'], string> = {
  positive: 'bg-emerald-500',
  warning: 'bg-amber-500',
  info: 'bg-fuchsia-500',
}

// تاریخ امروز — مونت پس از جلوگیری از ناسازگاری hydrate (بدون setState در اثر)
function useTodayFa() {
  return useSyncExternalStore(
    // هیچ منبع خارجی — فقط تفکیک رندر سرور (خالی) از کلاینت (تاریخ فارسی)
    () => () => {},
    () => new Date().toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    () => '',
  )
}

// کارت KPI با آیکون گرادیانی + اسپارک‌لاین روزانه — کل کارت قابل کلیک
function KpiCard({
  icon,
  tone,
  label,
  delay,
  onClick,
  spark,
  sparkColor,
  children,
}: {
  icon: LucideIcon
  tone: 'brand' | 'emerald' | 'amber' | 'rose'
  label: string
  delay: string
  onClick: () => void
  spark?: ChartDailyPoint[]
  sparkColor?: string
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
        {spark && spark.length > 0 ? <KpiSparkline data={spark} color={sparkColor ?? CHART.emerald} /> : null}
      </CardContent>
    </Card>
  )
}

// داشبورد سازمان: هیرو + KPI + نمودارهای هوشمند + دستیار + چک‌لیست
export function DashboardView({ me, onNavigate }: { me: Me; onNavigate: (key: string) => void }) {
  const [data, setData] = useState<DashboardResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [insights, setInsights] = useState<Insight[] | null>(null)
  const [insightsSource, setInsightsSource] = useState<'ai' | 'heuristic' | null>(null)
  const [insightsLoading, setInsightsLoading] = useState(true)
  const [insightsError, setInsightsError] = useState(false)
  const [charts, setCharts] = useState<ChartsResponse | null>(null)
  const todayFa = useTodayFa()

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

  // موتور داده نمودارها — یک فراخوانی برای همه نمودارهای هوشمند
  useEffect(() => {
    let cancelled = false
    api
      .get<ChartsResponse>('/api/reports/charts')
      .then((d) => {
        if (!cancelled) setCharts(d)
      })
      .catch(() => {
        /* نمودارها غیرحیاتی‌اند — کارت‌های اسکلتی باقی می‌مانند */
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

      {/* کارت‌های KPI — با اسپارک‌لاین روزانه هوشمند */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          icon={Wallet}
          tone="emerald"
          label="موجودی کیف پول"
          delay="60ms"
          onClick={() => onNavigate('wallet')}
          spark={charts?.daily30}
          sparkColor={CHART.emerald}
        >
          <CountUp value={data?.walletBalance ?? org.walletBalance} />
          <span className="ms-1 text-xs font-normal text-muted-foreground">تومان</span>
        </KpiCard>
        <KpiCard
          icon={FileText}
          tone="brand"
          label="فاکتور این ماه"
          delay="120ms"
          onClick={() => onNavigate('invoices')}
          spark={charts?.daily30}
          sparkColor={CHART.violet}
        >
          <CountUp value={usedThisMonth} />
          <span className="ms-1 text-xs font-normal text-muted-foreground">
            {quota === null ? 'نامحدود' : quota > 0 ? `از ${faNum(quota)}` : 'سقف پلن'}
          </span>
        </KpiCard>
        <KpiCard icon={Users} tone="amber" label="مشتریان" delay="180ms" onClick={() => onNavigate('customers')}>
          <CountUp value={data?.customersCount ?? 0} />
          <span className="ms-1 text-xs font-normal text-muted-foreground">مشتری ثبت‌شده</span>
        </KpiCard>
        <KpiCard icon={Send} tone="brand" label="ارسال به مؤدیان" delay="240ms" onClick={() => onNavigate('invoices')}>
          <CountUp value={data?.moadianSent ?? 0} />
          <span className="ms-1 text-xs font-normal text-muted-foreground">فاکتور ارسال‌شده</span>
        </KpiCard>
      </div>

      {/* نمودارهای هوشمند — روند درآمد + ترکیب وضعیت (نسخه ۶.۰) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <ChartCard
          icon={LineChart}
          title="روند درآمد هوشمند"
          className="lg:col-span-3"
          delay="80ms"
          badge={
            charts?.forecast ? (
              <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-[11px] text-emerald-700 dark:text-emerald-400">
                ورودی ۳۰ روزه: {formatToman(charts.forecast.metrics.paidRevenue30d)} تومان
              </Badge>
            ) : null
          }
        >
          {charts ? (
            <RevenueTrend
              months={charts.monthly12}
              onDrillDown={(monthKey) => {
                toast.info('در حال بازکردن فاکتورها برای بررسی جزئیات ماه…')
                onNavigate('invoices')
              }}
            />
          ) : (
            <div className="h-72 animate-pulse rounded-xl bg-muted" aria-hidden />
          )}
        </ChartCard>

        <ChartCard icon={ChartPie} title="ترکیب وضعیت فاکتورها" className="lg:col-span-2" delay="140ms">
          {charts ? (
            <StatusDonut data={charts.statusCounts} />
          ) : (
            <div className="h-72 animate-pulse rounded-xl bg-muted" aria-hidden />
          )}
        </ChartCard>
      </div>

      {/* نبض روزانه — فعالیت ۳۰ روز اخیر */}
      <ChartCard icon={Activity} title="نبض روزانه سازمان" delay="200ms">
        {charts ? (
          <DailyActivity data={charts.daily30} />
        ) : (
          <div className="h-40 animate-pulse rounded-xl bg-muted" aria-hidden />
        )}
      </ChartCard>

      {/* پیش‌بینی جریان نقدی + گزارش سنی مطالبات (نسخه ۶.۰ نموداری) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <ChartCard
          icon={CalendarClock}
          title="پیش‌بینی جریان نقدی"
          className="lg:col-span-3"
          delay="240ms"
          badge={
            charts?.forecast ? (
              <Badge variant="outline" className="text-[11px]">
                میانگین وصول: {charts.forecast.metrics.avgDaysToPay !== null ? `${faNum(charts.forecast.metrics.avgDaysToPay)} روز` : 'بدون سابقه'}
              </Badge>
            ) : null
          }
        >
          {charts ? (
            <div className="space-y-3">
              <ForecastBand scenarios={charts.forecast.scenarios} metrics={charts.forecast.metrics} />
              <ul className="space-y-1.5">
                {charts.forecast.narrative.map((line, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm leading-6 text-muted-foreground">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="h-72 animate-pulse rounded-xl bg-muted" aria-hidden />
          )}
        </ChartCard>

        <ChartCard icon={Clock3} title="سنی مطالبات" className="lg:col-span-2" delay="280ms">
          {charts ? (
            <AgingBars aging={charts.aging} />
          ) : (
            <div className="h-72 animate-pulse rounded-xl bg-muted" aria-hidden />
          )}
        </ChartCard>
      </div>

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
