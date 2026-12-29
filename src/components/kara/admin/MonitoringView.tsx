'use client'

/*
  فاز P6 (نسخهٔ ۵۰.۰) — نمای «پایش عملیاتی» پنل ادمین
  پایانِ «پایش فقط با curl روی /api/health» — اپراتور روند واقعی (نه فقط لحظه) را
  با چارت می‌بیند: تأخیر/توان‌عبوری/حافظه از نمونه‌های ۶۰ثانیه‌ای موتور opssample،
  هشدارهای فعال موتور قواعد RUNBOOK با شدت و راهکار، خانواده‌های داغ برای تشخیص.
  الگوی داده‌گیری همان قرارداد داشبورد ادمین (api.get + ApiClientError + reloadTick).
*/
import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, CheckCircle2, Database, Gauge, HardDrive, MemoryStick, RefreshCw, ShieldCheck, Timer, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateTimeFa } from '@/lib/money'
import { faNum } from '../charts/kit'
import { OpsLatencyTrend, OpsMemoryTrend, OpsThroughputTrend } from './OpsCharts'
import type { OpsAlert, OpsSamplePoint } from '@/lib/opssample'
import { Loading, PageHeader } from '../bits'

type MonitoringPayload = {
  current: {
    p50Ms: number
    p95Ms: number
    requests: number
    errors: number
    errorRatePct: number | null
    rssMb: number
    heapMb: number
    dbBytes: number | null
    walBytes: number | null
    cacheHitPct: number | null
    uptimeSec: number
  }
  samples: OpsSamplePoint[]
  skipped: number
  alerts: OpsAlert[]
  backup: { failures: number; lastFailureAt: string | null; last: { ok: boolean; file?: string; bytes?: number; ms: number; at: string; error?: string } | null }
  scheduler: { lastTickAt: string | null; lastTickMs: number | null; watchdogResets: number }
  families: Array<{ family: string; requests: number; errors: number; p50Ms: number; p95Ms: number; p99Ms: number; avgMs: number; maxMs: number; lastMs: number }>
  generatedAt: string
}

const SEVERITY: Record<OpsAlert['severity'], { label: string; cls: string }> = {
  critical: { label: 'بحرانی', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/40' },
  warning: { label: 'هشدار', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/40' },
  info: { label: 'اطلاع', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/40' },
}

const TH = 'bg-muted/50 text-start text-muted-foreground text-xs'
const TR = 'hover:bg-muted/40 transition'
const mb = (bytes: number | null): string => (bytes === null || bytes === undefined ? '—' : `${faNum(Math.round(bytes / 1048576))} MB`)

export function MonitoringView() {
  const [data, setData] = useState<MonitoringPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    api
      .get<MonitoringPayload>('/api/admin/monitoring')
      .then((d) => {
        if (!cancelled) {
          setData(d)
          setError(null)
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      })
    return () => {
      cancelled = true
    }
  }, [reloadTick])

  // پایش زنده — هم‌قرارداد تیک نمونه‌برداری سرور (۶۰ ثانیه)؛ پاکسازی اینتروال در unmount
  useEffect(() => {
    const t = setInterval(() => setReloadTick((v) => v + 1), 60_000)
    return () => clearInterval(t)
  }, [])

  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="پایش عملیاتی" description="روند زندهٔ سلامت پلتفرم و هشدارهای RUNBOOK" />
        <Card className="border-rose-500/40">
          <CardContent className="flex flex-col items-start gap-3 p-4">
            <div className="flex items-center gap-2 text-rose-400">
              <AlertTriangle className="h-4 w-4" />
              <span className="text-sm">{error}</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => setReloadTick((v) => v + 1)}>
              <RefreshCw className="h-3.5 w-3.5" /> تلاش مجدد
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }
  if (!data) return <Loading />

  const c = data.current
  const lastReq = data.samples.length > 0 ? data.samples[data.samples.length - 1].reqDelta : 0
  const p95Slo = c.p95Ms > 800

  return (
    <div className="space-y-4">
      <PageHeader
        title="پایش عملیاتی"
        description={`روند زندهٔ پلتفرم از نمونه‌های ۶۰ثانیه‌ای — ${faNum(data.samples.length)} نمونه در پنجرهٔ داشبورد${data.skipped > 0 ? ` · ${faNum(data.skipped)} خط خراب نادیده گرفته شد` : ''}`}
      >
        <Button size="sm" variant="outline" onClick={() => setReloadTick((v) => v + 1)}>
          <RefreshCw className="h-3.5 w-3.5" /> بروزرسانی
        </Button>
      </PageHeader>

      {/* هشدارهای فعال موتور RUNBOOK — مرتب بر شدت */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-emerald-400" /> هشدارهای عملیاتی فعال
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.alerts.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-400">
              <CheckCircle2 className="h-4 w-4" /> همه‌چیز سالم است — هیچ آستانه‌ای نقض نشده
            </div>
          ) : (
            data.alerts.map((a) => (
              <div key={a.id} className={`rounded-lg border p-3 ${SEVERITY[a.severity].cls}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md border border-current/40 px-1.5 py-0.5 text-[10px] font-bold">{SEVERITY[a.severity].label}</span>
                  <span className="text-sm font-semibold">{a.title}</span>
                </div>
                <div className="mt-1 text-xs opacity-90">{a.detail}</div>
                <div className="mt-1 text-[11px] opacity-75">راهکار: {a.hint}</div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* کارت‌های KPI */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={<Gauge className="h-4 w-4" />} label="p۹۵ سراسری" value={`${faNum(Math.round(c.p95Ms))} ms`} tone={p95Slo ? 'rose' : 'emerald'} sub={`SLO=۸۰۰ms · p۵۰=${faNum(Math.round(c.p50Ms))}ms`} />
        <Kpi icon={<Zap className="h-4 w-4" />} label="درخواست بازهٔ اخیر" value={faNum(lastReq)} tone="brand" sub={`مجموع از بوت: ${faNum(c.requests)}`} />
        <Kpi icon={<AlertTriangle className="h-4 w-4" />} label="نرخ خطا" value={c.errorRatePct === null ? '—' : `${faNum(c.errorRatePct)}٪`} tone={(c.errorRatePct ?? 0) > 5 ? 'rose' : 'emerald'} sub={`${faNum(c.errors)} خطای کل`} />
        <Kpi icon={<MemoryStick className="h-4 w-4" />} label="rss فرایند" value={`${faNum(Math.round(c.rssMb))} MB`} tone={c.rssMb > 1024 ? 'amber' : 'emerald'} sub={`heap=${faNum(Math.round(c.heapMb))}MB`} />
        <Kpi icon={<Database className="h-4 w-4" />} label="حجم دیتابیس" value={mb(c.dbBytes)} tone="fuchsia" sub="فایل اصلی SQLite" />
        <Kpi icon={<HardDrive className="h-4 w-4" />} label="حجم WAL" value={mb(c.walBytes)} tone={(c.walBytes ?? 0) > 64 * 1048576 ? 'amber' : 'emerald'} sub="نگهبان checkpoint فعال" />
        <Kpi icon={<Activity className="h-4 w-4" />} label="نرخ hit کش" value={c.cacheHitPct === null ? '—' : `${faNum(Math.round(c.cacheHitPct))}٪`} tone="brand" sub="LRU درون‌فرایندی" />
        <Kpi icon={<ShieldCheck className="h-4 w-4" />} label="پشتیبان‌گیری" value={data.backup.failures === 0 ? 'سالم' : `${faNum(data.backup.failures)} شکست`} tone={data.backup.failures === 0 ? 'emerald' : 'rose'} sub={data.backup.last ? `آخرین: ${faNum(Math.round((data.backup.last.bytes ?? 0) / 1024))}KB در ${faNum(data.backup.last.ms)}ms` : 'هنوز پشتیبان گرفته نشده'} />
      </div>

      {/* چارت‌های روند */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-base"><Gauge className="h-4 w-4 text-amber-400" /> روند تأخیر (p۹۵ / p۵۰)</CardTitle>
          </CardHeader>
          <CardContent><OpsLatencyTrend data={data.samples} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-base"><Zap className="h-4 w-4 text-cyan-400" /> توان‌عبوری و خطا (هر ۶۰ ثانیه)</CardTitle>
          </CardHeader>
          <CardContent><OpsThroughputTrend data={data.samples} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-base"><MemoryStick className="h-4 w-4 text-violet-400" /> حافظهٔ فرایند و حجم DB</CardTitle>
          </CardHeader>
          <CardContent><OpsMemoryTrend data={data.samples} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-base"><Timer className="h-4 w-4 text-sky-400" /> وضعیت زمان‌بند</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 pt-4 text-sm text-muted-foreground">
            <div>آخرین تیک: <span className="text-foreground">{data.scheduler.lastTickAt ? formatDateTimeFa(data.scheduler.lastTickAt) : '—'}</span></div>
            <div>مدت آخرین تیک: <span className="text-foreground">{data.scheduler.lastTickMs === null ? '—' : `${faNum(data.scheduler.lastTickMs)}ms`}</span></div>
            <div>فعال‌شدن نگهبان: <span className="text-foreground">{faNum(data.scheduler.watchdogResets)} بار</span></div>
            <div>عمر فرایند: <span className="text-foreground">{faNum(Math.round(c.uptimeSec / 60))} دقیقه</span></div>
            <div className="pt-1 text-[11px]">زمان تولید گزارش: {formatDateTimeFa(data.generatedAt)}</div>
          </CardContent>
        </Card>
      </div>

      {/* خانواده‌های داغ — ابزار تشخیص هشدارهای تأخیر/خطا */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">خانواده‌های داغ API (p۹۵ بر ترافیک)</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={TH}>خانواده</TableHead>
                <TableHead className={TH}>درخواست</TableHead>
                <TableHead className={TH}>p۹۵</TableHead>
                <TableHead className={TH}>p۹۹</TableHead>
                <TableHead className={TH}>خطا</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.families.slice(0, 10).map((f) => (
                <TableRow key={f.family}>
                  <TableCell className="font-medium">{f.family}</TableCell>
                  <TableCell>{faNum(f.requests)}</TableCell>
                  <TableCell className={f.p95Ms > 800 ? 'text-rose-400' : ''}>{faNum(Math.round(f.p95Ms))} ms</TableCell>
                  <TableCell>{faNum(Math.round(f.p99Ms))} ms</TableCell>
                  <TableCell className={f.errors > 0 ? 'text-amber-400' : ''}>{faNum(f.errors)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}

function Kpi({ icon, label, value, tone, sub }: { icon: React.ReactNode; label: string; value: string; tone: 'brand' | 'emerald' | 'amber' | 'rose' | 'fuchsia'; sub: string }) {
  const CLS: Record<string, string> = {
    brand: 'gradient-brand text-white',
    emerald: 'gradient-emerald text-white',
    amber: 'gradient-amber text-white',
    rose: 'gradient-rose text-white',
    fuchsia: 'bg-gradient-to-br from-fuchsia-500 to-pink-500 text-white',
  }
  return (
    <Card className={`border-0 ${CLS[tone]}`}>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-xs opacity-90">{icon}{label}</div>
        <div className="mt-2 text-2xl font-bold">{value}</div>
        <div className="mt-1 text-[11px] opacity-80">{sub}</div>
      </CardContent>
    </Card>
  )
}
