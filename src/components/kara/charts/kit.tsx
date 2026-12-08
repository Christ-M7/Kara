'use client'

/*
  کیت مشترک موتور بصری هوشمند کارا (نسخه ۷.۰)
  همه نمودارها از این کیت تغذیه می‌شوند: پالت برند، فرمت‌دهنده فارسی،
  تولتیپ شیشه‌ای RTL، کارت نمودار با نوار ابزار (خروجی PNG + تمام‌صفحه)،
  شمارنده متحرک KPI، چیپ‌های راهنمای تعاملی و حالت خالی.
  تم‌پذیری کامل روشن/تاریک با متغیرهای CSS — هیچ رنگ ثابتی خارج از پالت برند.
*/

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { type LucideIcon } from 'lucide-react'
import { Download, FileDown, Maximize2 } from 'lucide-react'
import { toast } from 'sonner'
import { GradientIcon } from '../bits'
import { buildCsv } from '@/lib/smart'

// ─── پالت نمودارها — برند آرورا (بنفش/فوشیا) + زمردی پول + هشدارهای گرم ───
export const CHART = {
  violet: '#a855f7',
  fuchsia: '#d946ef',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#f43f5e',
  orange: '#fb923c',
  cyan: '#06b6d4',
  zinc: '#a1a1aa',
} as const

export const STATUS_COLORS: Record<string, string> = {
  QUOTE: CHART.cyan,
  DRAFT: CHART.zinc,
  ISSUED: CHART.fuchsia,
  SENT: CHART.violet,
  PAID: CHART.emerald,
  CANCELED: CHART.rose,
}

// دسته‌های هزینه — رنگ پایدار بر اساس ترتیب ثابت دسته‌ها
export const CATEGORY_PALETTE = [CHART.violet, CHART.fuchsia, CHART.emerald, CHART.amber, CHART.cyan, CHART.orange, CHART.rose] as const

// سبد سنی — شدت رنگ با عمق معوقیت
export const AGING_COLORS: Record<string, string> = {
  current: CHART.emerald,
  d1_30: CHART.amber,
  d31_60: CHART.orange,
  d61_90: '#fb7185',
  d90plus: CHART.rose,
}

// ─── فرمت‌دهنده‌های فارسی ───
export const faNum = (v: number) => v.toLocaleString('fa-IR')
const compactFmt = new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 })
export const faCompact = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? compactFmt.format(n) : String(v ?? '')
}
// درصد با علامت — مثبت سبز ذهنی/منفی نارنجی در UI مدیریت می‌شود
export const faDelta = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : '−'}${faNum(Math.abs(v))}٪`)

// ─── تولتیپ شیشه‌ای RTL با اعداد فارسی ───
export type TooltipRow = {
  name: string
  value: number
  color: string
  unit?: 'toman' | 'count' | 'percent' | 'day'
  dim?: boolean
}

export function SmartTooltip({
  active,
  label,
  rows,
  footer,
}: {
  active?: boolean
  label?: string
  rows: TooltipRow[]
  footer?: string
}) {
  if (!active || rows.length === 0) return null
  return (
    <div
      dir="rtl"
      className="pointer-events-none min-w-40 rounded-2xl border bg-popover/95 px-3.5 py-2.5 shadow-xl backdrop-blur-md"
      role="status"
    >
      {label ? <p className="mb-2 border-b pb-1.5 text-xs font-bold">{label}</p> : null}
      <div className="space-y-1.5">
        {rows.map((r, i) => (
          <div key={`${r.name}-${i}`} className={`flex items-center gap-2 text-xs ${r.dim ? 'opacity-70' : ''}`}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.color }} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.name}</span>
            <span className="shrink-0 font-bold tabular-nums">
              {r.unit === 'percent' ? `${faNum(r.value)}٪` : r.unit === 'count' ? faNum(r.value) : r.unit === 'day' ? `${faNum(r.value)} روز` : faCompact(r.value)}
            </span>
            {r.unit === 'toman' || r.unit === undefined ? <span className="shrink-0 text-[10px] text-muted-foreground">تومان</span> : null}
          </div>
        ))}
      </div>
      {footer ? <p className="mt-2 border-t pt-1.5 text-[11px] text-muted-foreground">{footer}</p> : null}
    </div>
  )
}

// تبدیل payload خام recharts به ردیف‌های تولتیپ هوشمند
export type RawPayloadItem = { name?: unknown; value?: unknown; color?: string; payload?: Record<string, unknown> }
export function toTooltipRows(payload: RawPayloadItem[] | undefined, spec: { key: string; name: string; color: string; unit?: TooltipRow['unit'] }[]): TooltipRow[] {
  if (!payload || payload.length === 0) return []
  const get = (key: string): number | null => {
    const direct = payload.find((p) => typeof p.name === 'string' && p.name === key)
    const byDataKey = payload.find((p) => p.payload && key in p.payload)
    const v = direct?.value ?? byDataKey?.payload?.[key]
    return typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : null
  }
  return spec
    .map((s): TooltipRow | null => {
      const v = get(s.key)
      return v === null ? null : { name: s.name, value: v, color: s.color, unit: s.unit ?? 'toman' }
    })
    .filter((x): x is TooltipRow => x !== null)
}

// ─── خروجی PNG نمودار — سریال‌سازی SVG بدون وابستگی خارجی (نسخه ۷.۰) ───
// متغیرهای CSS استفاده‌شده در تیک‌ها (fill:var(--…)) پیش از رندر به مقدار واقعی تم ترجمه می‌شوند
function resolveSvgVars(svg: SVGElement): void {
  const root = getComputedStyle(document.documentElement)
  const resolve = (raw: string): string | null => {
    const m = /var\((--[\w-]+)\)/.exec(raw)
    if (!m) return null
    const v = root.getPropertyValue(m[1]).trim()
    return v || null
  }
  svg.querySelectorAll('*').forEach((el) => {
    for (const attr of ['stroke', 'fill'] as const) {
      const val = el.getAttribute(attr)
      if (val && val.includes('var(')) {
        const resolved = resolve(val)
        if (resolved) el.setAttribute(attr, resolved)
      }
    }
  })
}

export async function exportChartPng(container: HTMLElement | null, filename: string): Promise<void> {
  try {
    const svg = container?.querySelector('svg')
    if (!svg) {
      toast.error('نموداری برای خروجی گرفتن یافت نشد')
      return
    }
    const width = Math.max(320, Math.round(svg.clientWidth || 800))
    const height = Math.max(160, Math.round(svg.clientHeight || 400))
    const clone = svg.cloneNode(true) as SVGElement
    clone.setAttribute('width', String(width))
    clone.setAttribute('height', String(height))
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    resolveSvgVars(clone)

    const xml = new XMLSerializer().serializeToString(clone)
    const svgUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('SVG_RENDER_FAIL'))
      img.src = svgUrl
    })

    const scale = 2 // خروجی دوبرابر برای وضوح چاپ
    const canvas = document.createElement('canvas')
    canvas.width = width * scale
    canvas.height = height * scale
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('CANVAS_FAIL')
    // پس‌زمینه کارت — مطابق تم جاری
    const cardBg = getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || '#ffffff'
    ctx.fillStyle = cardBg
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

    const a = document.createElement('a')
    a.href = canvas.toDataURL('image/png')
    a.download = filename
    a.click()
    toast.success('خروجی PNG نمودار دانلود شد')
  } catch {
    toast.error('ساخت خروجی تصویر ناموفق بود')
  }
}

// ─── خروجی CSV نمودار — دانلود مستقیم با BOM سازگار اکسل فارسی (نسخه ۹.۰) ───
export function exportChartCsv(headers: string[], rows: (string | number | null | undefined)[][], filename: string): void {
  try {
    const csv = buildCsv(headers, rows)
    const blob = new Blob([csv], { type: 'text/csv; charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 3000)
    toast.success('خروجی CSV نمودار دانلود شد')
  } catch {
    toast.error('ساخت خروجی CSV ناموفق بود')
  }
}

// ─── نوار ابزار نمودار — دکمه خروجی PNG + CSV + تمام‌صفحه (نسخه ۹.۰) ───
export function ChartToolbar({
  containerRef,
  filename,
  title,
  onFullscreen,
  csv,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>
  filename: string
  title: string
  onFullscreen: () => void
  /** تعریف خروجی CSV — اگر داده شود، دکمه CSV فعال می‌شود (نسخه ۹.۰) */
  csv?: { headers: string[]; rows: () => (string | number | null | undefined)[][] }
}) {
  return (
    <span className="flex shrink-0 items-center gap-1" role="group" aria-label={`ابزار نمودار ${title}`}>
      {csv ? (
        <button
          type="button"
          onClick={() => exportChartCsv(csv.headers, csv.rows(), `${filename.replace(/\.png$/, '')}.csv`)}
          className="grid h-7 w-7 place-items-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label={`خروجی CSV ${title}`}
          title="خروجی CSV"
        >
          <FileDown className="h-3.5 w-3.5" aria-hidden />
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => void exportChartPng(containerRef.current, filename)}
        className="grid h-7 w-7 place-items-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        aria-label={`خروجی PNG ${title}`}
        title="خروجی PNG"
      >
        <Download className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button
        type="button"
        onClick={onFullscreen}
        className="grid h-7 w-7 place-items-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        aria-label={`نمایش تمام‌صفحه ${title}`}
        title="تمام‌صفحه"
      >
        <Maximize2 className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  )
}

// ─── کارت نمودار — قاب یکسان با عنوان گرادیانی + نوار ابزار (نسخه ۹.۰: خروجی CSV اختیاری) ───
export function ChartCard({
  icon,
  title,
  badge,
  actions,
  children,
  className,
  delay,
  csv,
}: {
  icon: LucideIcon
  title: string
  badge?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  delay?: string
  /** تعریف خروجی CSV — ردیف‌ها هنگام کلیک ساخته می‌شوند (نسخه ۹.۰) */
  csv?: { headers: string[]; rows: () => (string | number | null | undefined)[][] }
}) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const [full, setFull] = useState(false)

  return (
    <>
      <Card className={`animate-fade-up ${className ?? ''}`} style={delay ? { animationDelay: delay } : undefined}>
        <CardHeader className="pb-2">
          <CardTitle className="flex flex-wrap items-center gap-2.5 text-base">
            <GradientIcon icon={icon} tone="brand" />
            <span>{title}</span>
            {badge}
            <span className="flex-1" />
            {actions}
            <ChartToolbar
              containerRef={bodyRef}
              filename={`kara-chart-${title.replace(/\s+/g, '-')}.png`}
              title={title}
              onFullscreen={() => setFull(true)}
              csv={csv}
            />
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <div ref={bodyRef}>{children}</div>
        </CardContent>
      </Card>
      {full ? (
        <Dialog open={full} onOpenChange={setFull}>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <GradientIcon icon={icon} tone="brand" />
                {title}
              </DialogTitle>
            </DialogHeader>
            <div className="max-h-[70vh] overflow-y-auto scroll-slim">{children}</div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  )
}

// ─── چیپ‌های راهنمای تعاملی — کلیک = روشن/خاموش کردن سری ───
export function LegendChips({
  items,
  hidden,
  onToggle,
}: {
  items: { key: string; label: string; color: string }[]
  hidden: Record<string, boolean>
  onToggle: (key: string) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map((it) => {
        const off = hidden[it.key] === true
        return (
          <button
            key={it.key}
            type="button"
            onClick={() => onToggle(it.key)}
            aria-pressed={!off}
            aria-label={`${off ? 'نمایش' : 'پنهان'} ${it.label}`}
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all ${
              off ? 'border-dashed bg-transparent text-muted-foreground opacity-50' : 'border-transparent bg-muted/70 text-foreground hover:bg-muted'
            }`}
          >
            <span
              className="h-2.5 w-2.5 rounded-full transition-opacity"
              style={{ background: it.color, opacity: off ? 0.35 : 1 }}
              aria-hidden
            />
            {it.label}
          </button>
        )
      })}
    </div>
  )
}

// ─── حالت خالی نمودار ───
export function EmptyChart({ message }: { message: string }) {
  return (
    <div className="grid h-40 place-items-center rounded-xl border border-dashed text-sm text-muted-foreground">{message}</div>
  )
}

// ─── روایت هوشمند زیر نمودار — خط کوتاه با نقطه رنگی ───
export function NarrationLine({ text, tone = 'info' }: { text: string; tone?: 'positive' | 'warning' | 'info' }) {
  const dot = tone === 'positive' ? 'bg-emerald-500' : tone === 'warning' ? 'bg-amber-500' : 'bg-fuchsia-500'
  return (
    <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
      <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} aria-hidden />
      {text}
    </p>
  )
}

// ─── نشان تغییر درصدی با جهت رنگ ───
export function DeltaBadge({ pct, invert = false }: { pct: number | null; invert?: boolean }) {
  if (pct === null) return <span className="text-[11px] text-muted-foreground">—</span>
  const good = invert ? pct < 0 : pct > 0
  const bad = invert ? pct > 0 : pct < 0
  const cls = good ? 'text-emerald-600 dark:text-emerald-400' : bad ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground'
  const arrow = pct > 0 ? '▲' : pct < 0 ? '▼' : '■'
  return (
    <span className={`flex items-center gap-1 rounded-full bg-muted/60 px-2 py-0.5 text-[11px] font-bold ${cls}`} dir="ltr">
      <span aria-hidden>{arrow}</span>
      <span>{faDelta(pct)}</span>
    </span>
  )
}

// ─── انتخاب‌گر دوره — چیپ‌های ۶ ماه/۱۲ ماه ───
export function PeriodToggle({ value, onChange }: { value: 6 | 12; onChange: (v: 6 | 12) => void }) {
  const items: { v: 6 | 12; label: string }[] = [
    { v: 6, label: '۶ ماه' },
    { v: 12, label: '۱۲ ماه' },
  ]
  return (
    <div className="flex items-center gap-1 rounded-full border p-0.5" role="group" aria-label="بازه زمانی نمودار">
      {items.map((it) => (
        <button
          key={it.v}
          type="button"
          onClick={() => onChange(it.v)}
          aria-pressed={value === it.v}
          className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors ${
            value === it.v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
          }`}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}

// ─── سوییچ مقایسه با دورهٔ قبل — چیپ روشن/خاموش (نسخه ۸.۰) ───
export function CompareToggle({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  if (disabled) {
    return <span className="rounded-full border border-dashed px-2.5 py-1 text-[11px] text-muted-foreground opacity-60">مقایسه: ناموجود</span>
  }
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      aria-pressed={value}
      aria-label="مقایسه با دورهٔ قبل"
      className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors ${
        value ? 'border-transparent bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
      }`}
    >
      مقایسه با دورهٔ قبل
    </button>
  )
}

// ─── سوییچ پیش‌بینی روی روند — چیپ روشن/خاموش (نسخه ۹.۰) ───
export function ForecastToggle({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  if (disabled) {
    return <span className="rounded-full border border-dashed px-2.5 py-1 text-[11px] text-muted-foreground opacity-60">پیش‌بینی: ناموجود</span>
  }
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      aria-pressed={value}
      aria-label="نمایش پیش‌بینی سه ماه آینده"
      className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors ${
        value ? 'border-transparent bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
      }`}
    >
      پیش‌بینی ۳ ماه
    </button>
  )
}

// ─── شمارنده متحرک — عدد فارسی با انیمیشن شمارش صعودی (نسخه ۷.۰) ───
// setState داخل ریکوئست‌فریم انجام می‌شود (نه همگام در بدنه اثر) — سازگار با lint
export function CountUp({ value, durationMs = 900 }: { value: number; durationMs?: number }) {
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    // هدف نهایی — مقدار نامعتبر صفر فرض می‌شود؛ همه به‌روزرسانی‌ها داخل rAF (غیرهمگام)
    const target = Number.isFinite(value) ? value : 0
    let raf = 0
    const start = performance.now()
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / durationMs)
      const eased = 1 - Math.pow(1 - p, 3) // easeOutCubic
      setDisplay(Math.round(target * eased))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, durationMs])

  return <>{faNum(display)}</>
}

// هوک مدیریت سری‌های پنهان — مشترک بین نمودارهای تعاملی
export function useSeriesHidden(keys: string[]) {
  const storeKey = keys.join('|')
  const initial = useMemo(() => Object.fromEntries(storeKey.split('|').map((k) => [k, false])), [storeKey])
  const [hidden, setHidden] = useState<Record<string, boolean>>(initial)
  const toggle = (k: string) => setHidden((h) => ({ ...h, [k]: !h[k] }))
  return { hidden, toggle, setHidden }
}
