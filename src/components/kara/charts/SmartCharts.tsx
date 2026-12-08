'use client'

/*
  نمودارهای هوشمند کارا (نسخه ۶.۰) — فوق پیشرفته، تعاملی و مدرن
  ویژگی‌های مشترک: اعداد فارسی، RTL کامل، تولتیپ شیشه‌ای، انیمیشن نرم،
  راهنمای تعاملی (کلیک برای پنهان/نمایش سری)، تم روشن/تاریک و روایت هوشمند.
  هر نمودار وقتی داده ندارد، پیام فارسی واضح می‌دهد — هرگز سفید نمی‌ماند.
*/

import { useMemo, useState } from 'react'
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  Pie,
  PieChart,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  CHART,
  CATEGORY_PALETTE,
  AGING_COLORS,
  STATUS_COLORS,
  SmartTooltip,
  toTooltipRows,
  LegendChips,
  EmptyChart,
  NarrationLine,
  DeltaBadge,
  PeriodToggle,
  faNum,
  faCompact,
  useSeriesHidden,
  type RawPayloadItem,
  type TooltipRow,
} from './kit'
import { faNum as faN } from './kit'
import { EXPENSE_CATEGORY } from '@/lib/labels'
import { INVOICE_STATUS } from '@/lib/labels'
import type {
  ChartDailyPoint,
  ChartMonthPoint,
  ChartStatusPoint,
  ChartTopCustomer,
  ChartAging,
  ChartVatPoint,
  ChartForecastScenario,
  ChartForecastMetrics,
  PnlReport,
} from '@/lib/types'

// محور X RTL — ماه‌ها از راست به چپ
const axisX = { fontSize: 11, fill: 'var(--muted-foreground)' } as const
const GRID_STROKE = 'var(--border)'
const ANIM = { animationDuration: 900 }

// ─── ۱) اسپارک‌لاین KPI — ریزروند روزانه پرداخت داخل کارت‌ها ───
export function KpiSparkline({ data, color = CHART.emerald }: { data: ChartDailyPoint[]; color?: string }) {
  const series = useMemo(() => data.slice(-14).map((d, i) => ({ idx: i, v: d.paid })), [data])
  const allZero = series.every((s) => s.v === 0)
  if (allZero || series.length < 2) {
    return <div className="mt-1 h-8 rounded-md bg-muted/40" aria-hidden />
  }
  const id = `spark-${color.replace('#', '')}`
  return (
    <div className="mt-1 h-8" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={series} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={[0, 'dataMax + 1']} />
          <Line type="monotone" dataKey="v" stroke={color} strokeWidth={1.8} dot={false} isAnimationActive {...ANIM} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

// ─── ۲) فعالیت روزانه — ۳۰ روز اخیر با دو حالت میله‌ای و نقشه حرارتی (نسخه ۷.۰) ───
export function DailyActivity({ data }: { data: ChartDailyPoint[] }) {
  const { hidden, toggle } = useSeriesHidden(['issued', 'paid'])
  // حالت نمایش — میله یا نقشه حرارتی
  const [mode, setMode] = useState<'bars' | 'heat'>('bars')
  const hasAny = data.some((d) => d.issued > 0 || d.paid > 0)
  if (!hasAny) return <EmptyChart message="در ۳۰ روز اخیر فعالیتی ثبت نشده است" />

  // شدت رنگ نقشه حرارتی — نسبت به پرکارترین روز
  const maxDay = Math.max(1, ...data.map((d) => d.issued + d.paid))
  const heatStyle = (v: number): string => {
    const t = v / maxDay
    if (t === 0) return 'var(--muted)'
    if (t < 0.25) return 'rgba(168,85,247,0.25)'
    if (t < 0.5) return 'rgba(168,85,247,0.45)'
    if (t < 0.75) return 'rgba(168,85,247,0.7)'
    return '#a855f7'
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        {mode === 'bars' ? (
          <LegendChips
            items={[
              { key: 'issued', label: 'صادرشده روزانه', color: CHART.violet },
              { key: 'paid', label: 'پرداخت روزانه', color: CHART.emerald },
            ]}
            hidden={hidden}
            onToggle={toggle}
          />
        ) : (
          <span className="text-[11px] text-muted-foreground">شدت رنگ = حجم فعالیت روز</span>
        )}
        <span className="flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">۳۰ روز اخیر</span>
          <span className="flex items-center gap-1 rounded-full border p-0.5" role="group" aria-label="حالت نمایش فعالیت روزانه">
            <button
              type="button"
              onClick={() => setMode('bars')}
              aria-pressed={mode === 'bars'}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition-colors ${mode === 'bars' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
            >
              میله
            </button>
            <button
              type="button"
              onClick={() => setMode('heat')}
              aria-pressed={mode === 'heat'}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition-colors ${mode === 'heat' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
            >
              نقشه حرارتی
            </button>
          </span>
        </span>
      </div>
      {mode === 'bars' ? (
        <ResponsiveContainer width="100%" height={150}>
          <ComposedChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barGap={1}>
            <defs>
              <linearGradient id="gradDailyIssued" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CHART.violet} stopOpacity={0.9} />
                <stop offset="100%" stopColor={CHART.violet} stopOpacity={0.25} />
              </linearGradient>
              <linearGradient id="gradDailyPaid" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CHART.emerald} stopOpacity={0.9} />
                <stop offset="100%" stopColor={CHART.emerald} stopOpacity={0.25} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={GRID_STROKE} />
            <XAxis dataKey="label" tick={axisX} tickLine={false} axisLine={false} reversed interval={4} />
            <YAxis orientation="right" width={44} tick={axisX} tickLine={false} axisLine={false} tickFormatter={faCompact} />
            <Tooltip
              cursor={{ fill: 'var(--muted)', opacity: 0.4 }}
              content={(p) => (
                <SmartTooltip
                  active={p.active}
                  label={typeof p.label === 'string' ? p.label : ''}
                  rows={toTooltipRows(p.payload as RawPayloadItem[] | undefined, [
                    { key: 'issued', name: 'صادرشده', color: CHART.violet },
                    { key: 'paid', name: 'پرداخت‌شده', color: CHART.emerald },
                  ])}
                />
              )}
            />
            {!hidden.issued ? <Bar dataKey="issued" name="صادرشده" fill="url(#gradDailyIssued)" radius={[3, 3, 0, 0]} {...ANIM} /> : null}
            {!hidden.paid ? <Bar dataKey="paid" name="پرداخت‌شده" fill="url(#gradDailyPaid)" radius={[3, 3, 0, 0]} {...ANIM} /> : null}
          </ComposedChart>
        </ResponsiveContainer>
      ) : (
        <div>
          {/* شبکه نقشه حرارتی — ۳۰ سلول با شدت برند، مرتب از قدیمی به جدید */}
          <div className="grid grid-cols-6 gap-1 sm:grid-cols-10">
            {data.map((d) => {
              const total = d.issued + d.paid
              return (
                <div
                  key={d.key}
                  title={`${d.label} — صادرشده: ${faNum(d.issued)} · پرداخت: ${faNum(d.paid)} تومان`}
                  aria-label={`${d.label}: صادرشده ${faNum(d.issued)}، پرداخت ${faNum(d.paid)} تومان`}
                  className="group relative aspect-square rounded-md transition-transform hover:scale-110"
                  style={{ background: heatStyle(total) }}
                >
                  <span className="pointer-events-none absolute inset-0 grid place-items-center text-[8px] font-bold text-white opacity-0 transition-opacity group-hover:opacity-100">
                    {total > 0 ? faCompact(total) : ''}
                  </span>
                </div>
              )
            })}
          </div>
          <div className="mt-2 flex items-center justify-end gap-1.5 text-[10px] text-muted-foreground">
            <span>کم</span>
            {['rgba(168,85,247,0.25)', 'rgba(168,85,247,0.45)', 'rgba(168,85,247,0.7)', '#a855f7'].map((c) => (
              <span key={c} className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} aria-hidden />
            ))}
            <span>زیاد</span>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── ۳) روند درآمد — نمودار اصلی با انتخاب بازه، راهنمای تعاملی و روایت هوشمند ───
// هوک بازه نمایش — ۶ یا ۱۲ ماه
function usePeriod() {
  return useState<6 | 12>(6)
}

export function RevenueTrend({
  months,
  onDrillDown,
}: {
  months: ChartMonthPoint[]
  /** کلیک روی هر ماه — کلید ماه (YYYY-MM) برای امکان drill-down */
  onDrillDown?: (monthKey: string) => void
}) {
  const [period, setPeriod] = usePeriod()
  const { hidden, toggle } = useSeriesHidden(['issued', 'paid'])
  const rows = period === 6 ? months.slice(-6) : months
  const hasAny = rows.some((m) => m.issuedTotal > 0 || m.paidTotal > 0)

  // میانگین متحرک ۳ ماهه پرداخت — خط مرجع هوشمند (نسخه ۷.۰)
  const withMovingAvg = useMemo(
    () =>
      rows.map((m, i, arr) => {
        const window = arr.slice(Math.max(0, i - 2), i + 1).filter((x) => x.paidTotal > 0)
        const avg =
          window.length > 0 ? Math.round(window.reduce((a, x) => a + x.paidTotal, 0) / window.length) : null
        return { ...m, movingAvg: avg }
      }),
    [rows],
  )

  // روایت هوشمند — محاسبه قطعی روی داده‌های نمایش‌داده‌شده
  const narration = useMemo(() => {
    const paidRows = rows.filter((m) => m.paidTotal > 0)
    if (paidRows.length === 0) return null
    const sum = paidRows.reduce((a, m) => a + m.paidTotal, 0)
    const best = paidRows.reduce((a, m) => (m.paidTotal > a.paidTotal ? m : a), paidRows[0])
    const half = Math.floor(paidRows.length / 2)
    const firstHalf = paidRows.slice(0, half).reduce((a, m) => a + m.paidTotal, 0)
    const secondHalf = paidRows.slice(half).reduce((a, m) => a + m.paidTotal, 0)
    const trendUp = secondHalf >= firstHalf
    return {
      avg: Math.round(sum / paidRows.length),
      best,
      trendUp,
    }
  }, [rows])

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <LegendChips
          items={[
            { key: 'issued', label: 'صادرشده', color: CHART.violet },
            { key: 'paid', label: 'پرداخت‌شده', color: CHART.emerald },
          ]}
          hidden={hidden}
          onToggle={toggle}
        />
        <PeriodToggle value={period} onChange={setPeriod} />
      </div>
      {hasAny ? (
        <>
          <ResponsiveContainer width="100%" height={260}>
            <ComposedChart
              data={withMovingAvg}
              margin={{ top: 8, right: 4, left: 4, bottom: 0 }}
              onClick={(state) => {
                if (!onDrillDown) return
                const label = (state as { activeLabel?: unknown })?.activeLabel
                const row = rows.find((m) => m.label === label)
                if (row) onDrillDown(row.key)
              }}
              style={onDrillDown ? { cursor: 'pointer' } : undefined}
            >
              <defs>
                <linearGradient id="gradRevIssued" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART.violet} stopOpacity={0.4} />
                  <stop offset="100%" stopColor={CHART.violet} stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="gradRevPaid" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART.emerald} stopOpacity={0.4} />
                  <stop offset="100%" stopColor={CHART.emerald} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={GRID_STROKE} />
              <XAxis dataKey="label" tick={axisX} tickLine={false} axisLine={false} reversed />
              <YAxis orientation="right" width={48} tick={axisX} tickLine={false} axisLine={false} tickFormatter={faCompact} />
              <Tooltip
                cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '4 4' }}
                content={(p) => {
                  const point = rows.find((m) => m.label === p.label)
                  return (
                    <SmartTooltip
                      active={p.active}
                      label={typeof p.label === 'string' ? p.label : ''}
                      rows={toTooltipRows(p.payload as RawPayloadItem[] | undefined, [
                        { key: 'issuedTotal', name: 'صادرشده', color: CHART.violet },
                        { key: 'paidTotal', name: 'پرداخت‌شده', color: CHART.emerald },
                      ])}
                      footer={
                        point?.collectionPct !== null && point?.collectionPct !== undefined
                          ? `نرخ وصول این ماه: ${faNum(point.collectionPct)}٪${point.deltaPct !== null ? ` · تغییر نسبت به ماه قبل: ${faNum(Math.abs(point.deltaPct))}٪` : ''}`
                          : undefined
                      }
                    />
                  )
                }}
              />
              {!hidden.issued ? (
                <Area type="monotone" dataKey="issuedTotal" name="صادرشده" stroke={CHART.violet} strokeWidth={2.2} fill="url(#gradRevIssued)" activeDot={{ r: 5, strokeWidth: 2 }} {...ANIM} />
              ) : null}
              {!hidden.paid ? (
                <Area type="monotone" dataKey="paidTotal" name="پرداخت‌شده" stroke={CHART.emerald} strokeWidth={2.2} fill="url(#gradRevPaid)" activeDot={{ r: 5, strokeWidth: 2 }} {...ANIM} />
              ) : null}
              {/* خط مرجع میانگین متحرک ۳ ماهه — چشم‌انداز هوشمند روند */}
              <Line type="monotone" dataKey="movingAvg" name="میانگین متحرک ۳ ماه" stroke={CHART.amber} strokeWidth={1.6} strokeDasharray="5 4" dot={false} isAnimationActive {...ANIM} />
            </ComposedChart>
          </ResponsiveContainer>
          {narration ? (
            <div className="mt-3 space-y-1.5">
              <NarrationLine
                tone="positive"
                text={`میانگین پرداخت ماهانه: ${faN(narration.avg)} تومان — بهترین ماه: «${narration.best.label}» با ${faN(narration.best.paidTotal)} تومان`}
              />
              <NarrationLine
                tone={narration.trendUp ? 'positive' : 'warning'}
                text={narration.trendUp ? 'روند پرداخت در نیمه اخیر دوره صعودی است — ریتم فعلی را حفظ کنید.' : 'روند پرداخت در نیمه اخیر دوره نزولی است — پیگیری وصول را تقویت کنید.'}
              />
            </div>
          ) : null}
        </>
      ) : (
        <EmptyChart message="هنوز فاکتوری در این بازه ثبت نشده است" />
      )}
    </div>
  )
}

// ─── ۴) ترکیب وضعیت — دونات تعاملی با بخش فعال و مرکز پویا ───
export function StatusDonut({ data }: { data: ChartStatusPoint[] }) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null)
  const hasAny = data.some((s) => s.count > 0)
  if (!hasAny) return <EmptyChart message="هنوز فاکتوری ثبت نشده است" />
  const total = data.reduce((a, s) => a + s.count, 0)
  const active = activeIdx !== null ? data[activeIdx] : null
  return (
    <div>
      <div className="relative">
        <ResponsiveContainer width="100%" height={210}>
          <PieChart>
            <Pie
              data={data}
              dataKey="count"
              nameKey="status"
              innerRadius={58}
              outerRadius={82}
              paddingAngle={3}
              strokeWidth={2}
              stroke="var(--card)"
              onMouseEnter={(_, i) => setActiveIdx(i)}
              onMouseLeave={() => setActiveIdx(null)}
              {...ANIM}
            >
              {data.map((s, i) => (
                <Cell
                  key={s.status}
                  fill={STATUS_COLORS[s.status] ?? CHART.zinc}
                  style={{
                    transform: activeIdx === i ? 'scale(1.06)' : undefined,
                    transformOrigin: 'center',
                    transition: 'transform 200ms ease',
                    cursor: 'pointer',
                    filter: activeIdx === i ? 'brightness(1.15)' : undefined,
                  }}
                />
              ))}
            </Pie>
            <Tooltip
              content={(p) => {
                const st = data.find((s) => s.status === (p.payload?.[0]?.payload as ChartStatusPoint | undefined)?.status)
                if (!st) return null
                const pct = total > 0 ? Math.round((st.count / total) * 100) : 0
                return (
                  <SmartTooltip
                    active={p.active}
                    label={INVOICE_STATUS[st.status] ?? st.status}
                    rows={[
                      { name: 'تعداد', value: st.count, color: STATUS_COLORS[st.status] ?? CHART.zinc, unit: 'count' },
                      { name: 'جمع مبلغ', value: st.total, color: STATUS_COLORS[st.status] ?? CHART.zinc },
                      { name: 'سهم', value: pct, color: STATUS_COLORS[st.status] ?? CHART.zinc, unit: 'percent' },
                    ]}
                  />
                )
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
          <div className="text-center">
            <p className="text-2xl font-extrabold">{faNum(active ? active.count : total)}</p>
            <p className="text-[11px] text-muted-foreground">{active ? INVOICE_STATUS[active.status] ?? active.status : 'کل فاکتورها'}</p>
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
        {data.map((s) => (
          <div key={s.status} className="flex items-center gap-2 text-xs">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STATUS_COLORS[s.status] ?? CHART.zinc }} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{INVOICE_STATUS[s.status] ?? s.status}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">{total > 0 ? `${faNum(Math.round((s.count / total) * 100))}٪` : '۰٪'}</span>
            <span className="shrink-0 font-medium">{faNum(s.count)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── ۵) پیش‌بینی جریان نقدی — نوار سناریو + خط محتمل روی سه افق ───
export function ForecastBand({
  scenarios,
  metrics,
}: {
  scenarios: ChartForecastScenario[]
  metrics: ChartForecastMetrics
}) {
  const data = useMemo(
    () =>
      scenarios.map((s) => ({
        label: `${faNum(s.horizon)} روز`,
        pessimistic: s.pessimistic,
        expected: s.expected,
        optimistic: s.optimistic,
      })),
    [scenarios],
  )
  if (data.length === 0) return <EmptyChart message="داده کافی برای پیش‌بینی وجود ندارد" />
  return (
    <div>
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={GRID_STROKE} />
          <XAxis dataKey="label" tick={axisX} tickLine={false} axisLine={false} reversed />
          <YAxis orientation="right" width={48} tick={axisX} tickLine={false} axisLine={false} tickFormatter={faCompact} />
          <Tooltip
            cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '4 4' }}
            content={(p) => (
              <SmartTooltip
                active={p.active}
                label={typeof p.label === 'string' ? p.label : ''}
                rows={toTooltipRows(p.payload as RawPayloadItem[] | undefined, [
                  { key: 'optimistic', name: 'خوش‌بینانه', color: CHART.fuchsia },
                  { key: 'expected', name: 'محتمل', color: CHART.emerald },
                  { key: 'pessimistic', name: 'بدبینانه', color: CHART.rose },
                ])}
                footer={`ورودی روزانه فعلی: ${faNum(metrics.runRate30)} تومان`}
              />
            )}
          />
          <Line type="monotone" dataKey="optimistic" name="خوش‌بینانه" stroke={CHART.fuchsia} strokeWidth={2} strokeDasharray="6 4" dot={{ r: 4, fill: CHART.fuchsia }} {...ANIM} />
          <Line type="monotone" dataKey="expected" name="محتمل" stroke={CHART.emerald} strokeWidth={2.6} dot={{ r: 5, fill: CHART.emerald }} activeDot={{ r: 6 }} {...ANIM} />
          <Line type="monotone" dataKey="pessimistic" name="بدبینانه" stroke={CHART.rose} strokeWidth={2} strokeDasharray="6 4" dot={{ r: 4, fill: CHART.rose }} {...ANIM} />
        </LineChart>
      </ResponsiveContainer>
      <p className="mt-2 text-[11px] text-muted-foreground">سناریوها بر پایه ورودی روزانه {faNum(metrics.runRate30)} تومان و میانگین وصول {metrics.avgDaysToPay !== null ? `${faNum(metrics.avgDaysToPay)} روزه` : 'محافظه‌کارانه ۴۵ روزه'} محاسبه شده‌اند.</p>
    </div>
  )
}

// ─── ۶) سنی مطالبات — میله‌های افقی با رنگ شدت ───
export function AgingBars({ aging }: { aging: ChartAging }) {
  const buckets = [
    { key: 'current', label: 'جاری' },
    { key: 'd1_30', label: '۱ تا ۳۰ روز' },
    { key: 'd31_60', label: '۳۱ تا ۶۰ روز' },
    { key: 'd61_90', label: '۶۱ تا ۹۰ روز' },
    { key: 'd90plus', label: 'بیش از ۹۰ روز' },
  ].map((b) => ({
    name: b.label,
    value: aging.totals[b.key as keyof ChartAging['totals']],
    fill: AGING_COLORS[b.key],
  }))
  if (aging.grandTotal === 0) return <EmptyChart message="مطالبات بازی وجود ندارد — همه فاکتورها تسویه شده‌اند" />
  return (
    <div>
      <ResponsiveContainer width="100%" height={170}>
        <RadialBarChart data={buckets} innerRadius="28%" outerRadius="100%" startAngle={90} endAngle={-270} barCategoryGap="18%">
          <RadialBar dataKey="value" background={{ fill: 'var(--muted)' }} cornerRadius={6} {...ANIM} />
          <Tooltip
            content={(p) => {
              const row = (p.payload?.[0]?.payload as { name?: string; fill?: string } | undefined)
              const b = buckets.find((x) => x.name === row?.name)
              if (!b) return null
              const pct = aging.grandTotal > 0 ? Math.round((b.value / aging.grandTotal) * 100) : 0
              return (
                <SmartTooltip
                  active={p.active}
                  label={b.name}
                  rows={[
                    { name: 'مبلغ', value: b.value, color: b.fill },
                    { name: 'سهم', value: pct, color: b.fill, unit: 'percent' },
                  ]}
                />
              )
            }}
          />
        </RadialBarChart>
      </ResponsiveContainer>
      <div className="mt-1 space-y-1.5">
        {buckets.map((b) => {
          const pct = aging.grandTotal > 0 ? Math.round((b.value / aging.grandTotal) * 100) : 0
          return (
            <div key={b.name} className="flex items-center gap-2 text-xs">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: b.fill }} aria-hidden />
              <span className="w-28 shrink-0 text-muted-foreground">{b.name}</span>
              <div className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: b.fill }} aria-hidden />
              </div>
              <span className="w-24 shrink-0 text-end font-medium tabular-nums">{faNum(b.value)}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── ۷) مشتریان برتر — میله‌های افقی رتبه‌بندی با مدال ───
const MEDALS = ['#d4a017', '#9ca3af', '#b45309']
export function TopCustomersBars({ customers }: { customers: ChartTopCustomer[] }) {
  if (customers.length === 0) return <EmptyChart message="هنوز پرداختی ثبت نشده — با تسویه فاکتورها رتبه‌بندی ساخته می‌شود" />
  const data = customers.slice(0, 8).map((c) => ({ name: c.name, value: c.paidTotal, count: c.paidCount }))
  return (
    <div>
      <ResponsiveContainer width="100%" height={Math.max(180, data.length * 38 + 30)}>
        <ComposedChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id="gradTopCust" x1="1" y1="0" x2="0" y2="0">
              <stop offset="0%" stopColor={CHART.amber} stopOpacity={0.95} />
              <stop offset="100%" stopColor={CHART.amber} stopOpacity={0.3} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={GRID_STROKE} />
          <XAxis type="number" tick={axisX} tickLine={false} axisLine={false} tickFormatter={faCompact} />
          <YAxis type="category" dataKey="name" width={110} tick={{ ...axisX, fontSize: 11 }} tickLine={false} axisLine={false} reversed />
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.35 }}
            content={(p) => {
              const row = (p.payload?.[0]?.payload as { name?: string } | undefined)
              const b = data.find((x) => x.name === row?.name)
              if (!b) return null
              return (
                <SmartTooltip
                  active={p.active}
                  label={b.name}
                  rows={[
                    { name: 'جمع پرداخت', value: b.value, color: CHART.amber },
                    { name: 'تعداد فاکتور', value: b.count, color: CHART.amber, unit: 'count' },
                  ]}
                />
              )
            }}
          />
          <Bar dataKey="value" fill="url(#gradTopCust)" radius={[0, 6, 6, 0]} barSize={16} {...ANIM}>
            {data.map((_, i) => (
              <Cell key={i} fill={i < 3 ? MEDALS[i] : undefined} style={i < 3 ? undefined : undefined} />
            ))}
          </Bar>
        </ComposedChart>
      </ResponsiveContainer>
      <p className="mt-1 text-[11px] text-muted-foreground">سه نفر اول با رنگ مدال طلا، نقره و برنز مشخص شده‌اند.</p>
    </div>
  )
}

// ─── ۸) ترکیب هزینه‌ها — حلقه شعاعی دسته‌ها ───
export function ExpenseRadial({ categories }: { categories: { category: string; amount: number }[] }) {
  const rows = categories
    .filter((c) => c.amount > 0)
    .map((c, i) => ({
      name: EXPENSE_CATEGORY[c.category] ?? c.category,
      value: c.amount,
      fill: CATEGORY_PALETTE[i % CATEGORY_PALETTE.length],
    }))
  if (rows.length === 0) return <EmptyChart message="هزینه‌ای در این دوره ثبت نشده است" />
  const total = rows.reduce((a, r) => a + r.value, 0)
  return (
    <div>
      <ResponsiveContainer width="100%" height={190}>
        <RadialBarChart data={rows} innerRadius="24%" outerRadius="100%" startAngle={90} endAngle={-270} barCategoryGap="16%">
          <RadialBar dataKey="value" background={{ fill: 'var(--muted)' }} cornerRadius={5} {...ANIM} />
          <Tooltip
            content={(p) => {
              const row = (p.payload?.[0]?.payload as { name?: string } | undefined)
              const b = rows.find((x) => x.name === row?.name)
              if (!b) return null
              const pct = total > 0 ? Math.round((b.value / total) * 100) : 0
              return (
                <SmartTooltip
                  active={p.active}
                  label={b.name}
                  rows={[
                    { name: 'مبلغ', value: b.value, color: b.fill },
                    { name: 'سهم', value: pct, color: b.fill, unit: 'percent' },
                  ]}
                />
              )
            }}
          />
        </RadialBarChart>
      </ResponsiveContainer>
      <div className="mt-1 space-y-1.5">
        {rows.map((r) => {
          const pct = total > 0 ? Math.round((r.value / total) * 100) : 0
          return (
            <div key={r.name} className="flex items-center gap-2 text-xs">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.fill }} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.name}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{faNum(pct)}٪</span>
              <span className="w-24 shrink-0 text-end font-medium tabular-nums">{faNum(r.value)}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── ۹) سود و زیان — ستون درآمد/هزینه + خط سود ───
export function PnlComposed({ series }: { series: PnlReport['series'] }) {
  const { hidden, toggle } = useSeriesHidden(['revenue', 'expenses', 'profit'])
  const hasAny = series.some((s) => s.revenue > 0 || s.expenses > 0)
  if (!hasAny) return <EmptyChart message="در ۱۲ ماه اخیر درآمد یا هزینه‌ای ثبت نشده است" />
  const profitableMonths = series.filter((s) => s.revenue > 0 && s.profit > 0).length
  const activeMonths = series.filter((s) => s.revenue > 0 || s.expenses > 0).length
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <LegendChips
          items={[
            { key: 'revenue', label: 'درآمد', color: CHART.emerald },
            { key: 'expenses', label: 'هزینه', color: CHART.rose },
            { key: 'profit', label: 'سود خالص', color: CHART.amber },
          ]}
          hidden={hidden}
          onToggle={toggle}
        />
      </div>
      <ResponsiveContainer width="100%" height={240}>
        <ComposedChart data={series} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={2}>
          <defs>
            <linearGradient id="gradPnlRev" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.emerald} stopOpacity={0.95} />
              <stop offset="100%" stopColor={CHART.emerald} stopOpacity={0.35} />
            </linearGradient>
            <linearGradient id="gradPnlExp" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.rose} stopOpacity={0.95} />
              <stop offset="100%" stopColor={CHART.rose} stopOpacity={0.35} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={GRID_STROKE} />
          <XAxis dataKey="label" tick={{ ...axisX, fontSize: 10 }} tickLine={false} axisLine={false} reversed />
          <YAxis orientation="right" width={48} tick={axisX} tickLine={false} axisLine={false} tickFormatter={faCompact} />
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.3 }}
            content={(p) => {
              const point = series.find((s) => s.label === p.label)
              return (
                <SmartTooltip
                  active={p.active}
                  label={typeof p.label === 'string' ? p.label : ''}
                  rows={toTooltipRows(p.payload as RawPayloadItem[] | undefined, [
                    { key: 'revenue', name: 'درآمد', color: CHART.emerald },
                    { key: 'expenses', name: 'هزینه', color: CHART.rose },
                    { key: 'profit', name: 'سود خالص', color: CHART.amber },
                  ])}
                  footer={
                    point && point.revenue > 0
                      ? `حاشیه سود این ماه: ${faNum(Math.round((point.profit / point.revenue) * 100))}٪`
                      : undefined
                  }
                />
              )
            }}
          />
          {!hidden.revenue ? <Bar dataKey="revenue" name="درآمد" fill="url(#gradPnlRev)" radius={[4, 4, 0, 0]} {...ANIM} /> : null}
          {!hidden.expenses ? <Bar dataKey="expenses" name="هزینه" fill="url(#gradPnlExp)" radius={[4, 4, 0, 0]} {...ANIM} /> : null}
          {!hidden.profit ? <Line type="monotone" dataKey="profit" name="سود خالص" stroke={CHART.amber} strokeWidth={2.4} dot={false} activeDot={{ r: 5 }} {...ANIM} /> : null}
        </ComposedChart>
      </ResponsiveContainer>
      <NarrationLine
        tone={profitableMonths === activeMonths ? 'positive' : 'info'}
        text={profitableMonths > 0 ? `${faNum(profitableMonths)} از ${faNum(activeMonths)} ماه فعال، سودده بوده‌اند.` : 'هنوز ماه سودده‌ای ثبت نشده — هزینه‌ها را با تب «سود و زیان» مدیریت کنید.'}
      />
    </div>
  )
}

// ─── تحلیلی گزارش‌ها — ستون صادرشده/پرداخت + خط نرخ وصول (نسخه ۶.۰) ───
export function AnalyticsComposed({ months }: { months: ChartMonthPoint[] }) {
  const { hidden, toggle } = useSeriesHidden(['issuedTotal', 'paidTotal', 'collectionPct'])
  const hasAny = months.some((m) => m.issuedTotal > 0 || m.paidTotal > 0)
  if (!hasAny) return <EmptyChart message="در ۱۲ ماه اخیر فاکتوری صادر نشده است" />
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <LegendChips
          items={[
            { key: 'issuedTotal', label: 'صادرشده', color: CHART.violet },
            { key: 'paidTotal', label: 'پرداخت‌شده', color: CHART.emerald },
            { key: 'collectionPct', label: 'نرخ وصول', color: CHART.amber },
          ]}
          hidden={hidden}
          onToggle={toggle}
        />
        <span className="flex-1" />
        <span className="text-[11px] text-muted-foreground">نرخ وصول روی محور چپ (٪)</span>
      </div>
      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart data={months} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={2}>
          <defs>
            <linearGradient id="gradAnIssued" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.violet} stopOpacity={0.95} />
              <stop offset="100%" stopColor={CHART.violet} stopOpacity={0.3} />
            </linearGradient>
            <linearGradient id="gradAnPaid" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.emerald} stopOpacity={0.95} />
              <stop offset="100%" stopColor={CHART.emerald} stopOpacity={0.3} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={GRID_STROKE} />
          <XAxis dataKey="label" tick={{ ...axisX, fontSize: 10 }} tickLine={false} axisLine={false} reversed />
          <YAxis yAxisId="money" orientation="right" width={48} tick={axisX} tickLine={false} axisLine={false} tickFormatter={faCompact} />
          <YAxis yAxisId="rate" orientation="left" width={36} tick={axisX} tickLine={false} axisLine={false} tickFormatter={(v) => faNum(Number(v))} domain={[0, 100]} />
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.3 }}
            content={(p) => {
              const point = months.find((m) => m.label === p.label)
              return (
                <SmartTooltip
                  active={p.active}
                  label={typeof p.label === 'string' ? p.label : ''}
                  rows={[
                    ...toTooltipRows(p.payload as RawPayloadItem[] | undefined, [
                      { key: 'issuedTotal', name: 'صادرشده', color: CHART.violet },
                      { key: 'paidTotal', name: 'پرداخت‌شده', color: CHART.emerald },
                    ]),
                    ...(point?.collectionPct !== null && point?.collectionPct !== undefined
                      ? [{ name: 'نرخ وصول', value: point.collectionPct, color: CHART.amber, unit: 'percent' as const }]
                      : []),
                  ]}
                  footer={
                    point && point.issuedCount > 0
                      ? `${faNum(point.issuedCount)} فاکتور صادر · ${faNum(point.paidCount)} پرداخت‌شده`
                      : undefined
                  }
                />
              )
            }}
          />
          {!hidden.issuedTotal ? <Bar yAxisId="money" dataKey="issuedTotal" name="صادرشده" fill="url(#gradAnIssued)" radius={[4, 4, 0, 0]} {...ANIM} /> : null}
          {!hidden.paidTotal ? <Bar yAxisId="money" dataKey="paidTotal" name="پرداخت‌شده" fill="url(#gradAnPaid)" radius={[4, 4, 0, 0]} {...ANIM} /> : null}
          {!hidden.collectionPct ? (
            <Line yAxisId="rate" type="monotone" dataKey="collectionPct" name="نرخ وصول" stroke={CHART.amber} strokeWidth={2.2} strokeDasharray="7 4" dot={{ r: 3, fill: CHART.amber }} activeDot={{ r: 5 }} {...ANIM} />
          ) : null}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

// ─── ۱۰) مالیات ارزش افزوده — ستون ۱۲ ماهه با نشان دوره جاری ───
export function VatBars({ series, selectedKey }: { series: ChartVatPoint[]; selectedKey?: string }) {
  const hasAny = series.some((s) => s.taxSum > 0)
  if (!hasAny) return <EmptyChart message="در ۱۲ ماه اخیر مالیات اظهارشده‌ای وجود ندارد" />
  const sum = series.reduce((a, s) => a + s.taxSum, 0)
  return (
    <div>
      <ResponsiveContainer width="100%" height={200}>
        <ComposedChart data={series} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id="gradVat" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.cyan} stopOpacity={0.95} />
              <stop offset="100%" stopColor={CHART.cyan} stopOpacity={0.3} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={GRID_STROKE} />
          <XAxis dataKey="label" tick={{ ...axisX, fontSize: 10 }} tickLine={false} axisLine={false} reversed />
          <YAxis orientation="right" width={48} tick={axisX} tickLine={false} axisLine={false} tickFormatter={faCompact} />
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.3 }}
            content={(p) => (
              <SmartTooltip
                active={p.active}
                label={typeof p.label === 'string' ? p.label : ''}
                rows={toTooltipRows(p.payload as RawPayloadItem[] | undefined, [{ key: 'taxSum', name: 'مالیات دوره', color: CHART.cyan }])}
              />
            )}
          />
          <Bar dataKey="taxSum" name="مالیات دوره" radius={[4, 4, 0, 0]} {...ANIM}>
            {series.map((s, i) => (
              <Cell key={s.key} fill={s.key === selectedKey ? CHART.fuchsia : 'url(#gradVat)'} style={{ cursor: 'pointer' }} onClick={() => window.dispatchEvent(new CustomEvent('kara:vat-month', { detail: s.key }))} />
            ))}
          </Bar>
        </ComposedChart>
      </ResponsiveContainer>
      <NarrationLine text={`جمع مالیات ۱۲ ماه اخیر: ${faNum(sum)} تومان — با کلیک روی هر ستون، جدول همان دوره باز می‌شود.`} />
    </div>
  )
}
