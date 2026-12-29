'use client'

/*
  فاز P6 (نسخهٔ ۵۰.۰) — چارت‌های روند عملیاتی داشبورد «پایش»
  همان قرارداد زبان «آرورا» چارت‌های کارا: recharts + kit مشترک (CHART/EmptyChart/
  faNum)، پاسخ‌گو با ResponsiveContainer، حالت خالی صریح، اعداد فارسی در تولتیپ.
  داده از نمونه‌های JSONL موتور opssample می‌آید (روند واقعی، نه ادعا).
*/
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CHART, EmptyChart, faNum } from '../charts/kit'
import type { OpsSamplePoint } from '@/lib/opssample'

// برچسب محور زمان — HH:MM از ISO با ارقام فارسی (ساعت UTC سرور، ثابت و بی‌ابهام)
const hhmm = (iso: string): string =>
  iso.length >= 16 ? iso.slice(11, 16).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]) : ''

const AXIS = { stroke: 'rgba(148,163,184,0.55)', fontSize: 11 }
const GRID = 'rgba(148,163,184,0.18)'

/** روند تأخیر — p95 (زرد) و p50 (سبز) بر پنجرهٔ نمونه‌ها؛ خط SLO ۸۰۰ms مرجع */
export function OpsLatencyTrend({ data }: { data: OpsSamplePoint[] }) {
  if (data.length < 2) return <EmptyChart message="هنوز نمونهٔ کافی برای روند تأخیر ثبت نشده — چند دقیقه دیگر برمی‌گردید" />
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="opsP95Fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={CHART.amber} stopOpacity={0.35} />
            <stop offset="100%" stopColor={CHART.amber} stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id="opsP50Fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={CHART.emerald} stopOpacity={0.3} />
            <stop offset="100%" stopColor={CHART.emerald} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="ts" tickFormatter={hhmm} tick={AXIS} tickLine={false} axisLine={false} minTickGap={40} reversed />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} unit="ms" orientation="right" />
        <Tooltip
          contentStyle={{ background: 'rgba(15,23,42,0.94)', border: '1px solid rgba(148,163,184,0.3)', borderRadius: 12, fontSize: 12 }}
          labelFormatter={(v) => `ساعت ${String(v)}`}
          formatter={(value, name) => [`${faNum(Math.round(Number(value)))} ms`, String(name)]}
        />
        <Area type="monotone" dataKey="p95Ms" name="p۹۵" stroke={CHART.amber} strokeWidth={2} fill="url(#opsP95Fill)" dot={false} />
        <Area type="monotone" dataKey="p50Ms" name="p۵۰" stroke={CHART.emerald} strokeWidth={2} fill="url(#opsP50Fill)" dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

/** توان‌عبوری — تعداد درخواست هر بازهٔ ۶۰ثانیه‌ای (ستون) و خطای همان بازه (خط) */
export function OpsThroughputTrend({ data }: { data: OpsSamplePoint[] }) {
  if (data.length < 2) return <EmptyChart message="هنوز نمونهٔ کافی برای روند توان‌عبوری ثبت نشده" />
  return (
    <ResponsiveContainer width="100%" height={240}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="ts" tickFormatter={hhmm} tick={AXIS} tickLine={false} axisLine={false} minTickGap={40} reversed />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} orientation="right" allowDecimals={false} />
        <Tooltip
          contentStyle={{ background: 'rgba(15,23,42,0.94)', border: '1px solid rgba(148,163,184,0.3)', borderRadius: 12, fontSize: 12 }}
          labelFormatter={(v) => `ساعت ${String(v)}`}
          formatter={(value, name) => [faNum(Math.round(Number(value))), String(name)]}
        />
        <Bar dataKey="reqDelta" name="درخواست" fill={CHART.cyan} radius={[3, 3, 0, 0]} maxBarSize={18} />
        <Line type="monotone" dataKey="errDelta" name="خطا" stroke={CHART.rose} strokeWidth={2} dot={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/** رشد حافظه و دیتابیس — rss فرایند (بنفش) و حجم فایل DB (کهربایی) بر MB */
export function OpsMemoryTrend({ data }: { data: OpsSamplePoint[] }) {
  const shaped = data.map((s) => ({ ts: s.ts, rssMb: s.rssMb, dbMb: Math.round((s.dbBytes / 1048576) * 10) / 10 }))
  if (shaped.length < 2) return <EmptyChart message="هنوز نمونهٔ کافی برای روند حافظه ثبت نشده" />
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={shaped} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="ts" tickFormatter={hhmm} tick={AXIS} tickLine={false} axisLine={false} minTickGap={40} reversed />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={48} unit="MB" orientation="right" />
        <Tooltip
          contentStyle={{ background: 'rgba(15,23,42,0.94)', border: '1px solid rgba(148,163,184,0.3)', borderRadius: 12, fontSize: 12 }}
          labelFormatter={(v) => `ساعت ${String(v)}`}
          formatter={(value, name) => [`${faNum(Math.round(Number(value)))} MB`, String(name)]}
        />
        <Line type="monotone" dataKey="rssMb" name="rss فرایند" stroke={CHART.violet} strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="dbMb" name="حجم DB" stroke={CHART.amber} strokeWidth={2} dot={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}
