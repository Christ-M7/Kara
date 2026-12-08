'use client'

/*
  گزارش‌های سازمان — دلتا ۴.۰-۵ + دلتا ۵.۰-۳/۴ + نسخه ۶.۰ (موتور بصری)
  سه تب: تحلیلی (نمودار ترکیبی + نبض روزانه + مشتریان برتر) · مالیات ارزش افزوده
  (نمودار ۱۲ ماهه + دوره‌ای + CSV) · سود و زیان (نمودار + حلقه دسته‌ها + جدول‌ها).
*/

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiClientError, authedFetch } from '@/lib/client/api'
import { formatToman, parseAmount } from '@/lib/money'
import { EXPENSE_CATEGORY } from '@/lib/labels'
import { last12Months } from '@/lib/jalali'
import { type ChartsResponse, type Expense, type ExpensesResponse, type Me, type PnlReport, type VatReport } from '@/lib/types'
import { type LucideIcon } from 'lucide-react'
import {
  BarChart3,
  Clock3,
  Crown,
  Download,
  Landmark,
  LineChart,
  Percent,
  PiggyBank,
  Plus,
  Receipt,
  TrendingDown,
  TrendingUp,
  Wallet2,
} from 'lucide-react'
import { EmptyState, GradientIcon, Loading, Money, PageHeader, StatusBadge, SubmitButton } from '../bits'
import { ChartCard } from '../charts/kit'
import { AnalyticsComposed, TopCustomersBars, DailyActivity, ExpenseRadial, PnlComposed, VatBars } from '../charts/SmartCharts'

const faNum = (v: number) => v.toLocaleString('fa-IR')

function MiniKpi({
  icon,
  tone,
  label,
  delay,
  children,
}: {
  icon: LucideIcon
  tone: 'brand' | 'emerald' | 'amber' | 'rose'
  label: string
  delay: string
  children: React.ReactNode
}) {
  return (
    <Card className="card-hover animate-fade-up" style={{ animationDelay: delay }}>
      <CardContent className="flex items-center gap-3 p-4">
        <GradientIcon icon={icon} tone={tone} />
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="mt-1 text-lg leading-none">{children}</p>
        </div>
      </CardContent>
    </Card>
  )
}

// ─── تب ۱: تحلیلی (نسخه ۶.۰ — موتور بصری هوشمند) ───
function AnalyticsTab() {
  const [data, setData] = useState<ChartsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api
      .get<ChartsResponse>('/api/reports/charts')
      .then((d) => {
        if (!cancelled) setData(d)
      })
      .catch((e) => {
        if (!cancelled) {
          const msg = e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور'
          setError(msg)
          toast.error(msg)
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  const months = data?.monthly12 ?? []
  const issuedTotalSum = months.reduce((a, m) => a + m.issuedTotal, 0)
  const paidTotalSum = months.reduce((a, m) => a + m.paidTotal, 0)

  if (error) {
    return (
      <Card className="border-rose-200 dark:border-rose-500/30">
        <CardContent className="p-4 text-sm text-rose-700 dark:text-rose-400">{error}</CardContent>
      </Card>
    )
  }
  if (data === null) return <Loading label="در حال محاسبه گزارش‌ها..." />

  return (
    <>
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MiniKpi icon={TrendingUp} tone="brand" label="جمع صادرشده ۱۲ ماه" delay="0ms">
          <span className="font-extrabold">{formatToman(issuedTotalSum)}</span>
          <span className="ms-1 text-xs font-normal text-muted-foreground">تومان</span>
        </MiniKpi>
        <MiniKpi icon={TrendingUp} tone="emerald" label="جمع پرداخت‌شده ۱۲ ماه" delay="80ms">
          <span className="font-extrabold">{formatToman(paidTotalSum)}</span>
          <span className="ms-1 text-xs font-normal text-muted-foreground">تومان</span>
        </MiniKpi>
        <MiniKpi icon={Percent} tone="amber" label="نرخ وصول" delay="160ms">
          <span className="font-extrabold">{data.kpis.collectionRatePct !== null ? `${faNum(data.kpis.collectionRatePct)}٪` : '—'}</span>
        </MiniKpi>
        <MiniKpi icon={Clock3} tone="brand" label="میانگین روز وصول" delay="240ms">
          <span className="font-extrabold">{data.kpis.avgDaysToPay !== null ? faNum(data.kpis.avgDaysToPay) : '—'}</span>
          <span className="ms-1 text-xs font-normal text-muted-foreground">{data.kpis.avgDaysToPay !== null ? 'روز' : 'بدون سابقه'}</span>
        </MiniKpi>
      </div>

      {/* نمودار تحلیلی هوشمند — ستون صادرشده/پرداخت + خط نرخ وصول */}
      <ChartCard icon={BarChart3} title="روند ماهانه و نرخ وصول (۱۲ ماه اخیر)" className="animate-fade-up mb-4">
        <AnalyticsComposed months={months} />
      </ChartCard>

      {/* نبض روزانه — زمینه ۳۰ روزه */}
      <ChartCard icon={LineChart} title="فعالیت ۳۰ روز اخیر" className="animate-fade-up mb-4" delay="80ms">
        {data.daily30 ? <DailyActivity data={data.daily30} /> : null}
      </ChartCard>

      <Card className="animate-fade-up">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2.5 text-base">
            <GradientIcon icon={Crown} tone="amber" />
            مشتریان برتر بر پایه پرداخت (۱۲ ماه اخیر)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <TopCustomersBars customers={data.topCustomers} />
          <p className="mt-3 px-1 text-[11px] text-muted-foreground">
            معوق فعلی سازمان: {formatToman(data.kpis.overdueTotal)} تومان ({faNum(data.kpis.unpaidCount)} فاکتور باز — {faNum(data.kpis.overdueCount)} سررسید گذشته)
          </p>
        </CardContent>
      </Card>
    </>
  )
}

// ─── تب ۲: مالیات ارزش افزوده (دلتا ۵.۰-۳ + نمودار نسخه ۶.۰) ───
function VatTab() {
  const months = useMemo(() => last12Months().reverse(), [])
  const [monthKey, setMonthKey] = useState<string>(months[0]?.key ?? '')
  const [data, setData] = useState<VatReport | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (key: string) => {
    setLoading(true)
    try {
      const d = await api.get<VatReport>(`/api/reports/vat?month=${encodeURIComponent(key)}`)
      setData(d)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای بارگذاری گزارش مالیات')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (monthKey) load(monthKey)
  }, [monthKey, load])

  // کلیک روی ستون‌های نمودار مالیات → انتخاب همان دوره
  useEffect(() => {
    const onPick = (e: Event) => {
      const key = (e as CustomEvent<string>).detail
      if (typeof key === 'string' && /^\d{4}-\d{2}$/.test(key)) setMonthKey(key)
    }
    window.addEventListener('kara:vat-month', onPick)
    return () => window.removeEventListener('kara:vat-month', onPick)
  }, [])

  const downloadCsv = async () => {
    try {
      const res = await authedFetch(`/api/reports/vat/csv?month=${encodeURIComponent(monthKey)}`)
      if (!res.ok) {
        toast.error('خطای ساخت خروجی CSV')
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `kara-vat-${monthKey}.csv`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('خروجی CSV دانلود شد')
    } catch {
      toast.error('خطای دانلود CSV')
    }
  }

  const selected = months.find((m) => m.key === monthKey)

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select value={monthKey} onValueChange={setMonthKey}>
          <SelectTrigger className="w-56" aria-label="انتخاب دوره">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-56">
            {months.map((m) => (
              <SelectItem key={m.key} value={m.key}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={downloadCsv}>
          <Download className="h-4 w-4" />
          خروجی CSV
        </Button>
        <p className="text-xs text-muted-foreground">پایه گزارش: فاکتورهای صادرشده در دوره (پیش‌نویس، پیشفاکتور و ابطال‌شده محسوب نمی‌شوند)</p>
      </div>

      {loading ? (
        <Loading label="در حال محاسبه گزارش مالیات..." />
      ) : data === null ? (
        <EmptyState icon={Landmark} title="گزارش در دسترس نیست" description="دوره دیگری را انتخاب کنید." />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MiniKpi icon={Receipt} tone="brand" label={`جمع پایه ${data.label}`} delay="0ms">
              <span className="font-extrabold">
                <Money value={data.summary.subtotalSum} />
              </span>
            </MiniKpi>
            <MiniKpi icon={Percent} tone="amber" label="مالیات ارزش افزوده دوره" delay="80ms">
              <span className="font-extrabold">
                <Money value={data.summary.taxSum} />
              </span>
            </MiniKpi>
            <MiniKpi icon={TrendingDown} tone="emerald" label="جمع تخفیف‌ها (ماده ۱۷)" delay="160ms">
              <span className="font-extrabold">
                <Money value={data.summary.discountSum} />
              </span>
            </MiniKpi>
            <MiniKpi icon={TrendingUp} tone="brand" label="جمع کل دوره" delay="240ms">
              <span className="font-extrabold">
                <Money value={data.summary.totalSum} />
              </span>
            </MiniKpi>
          </div>

          {/* نمودار زمینه مالیات ۱۲ ماهه — کلیک روی ستون = انتخاب دوره */}
          {data.series12 ? (
            <ChartCard icon={Landmark} title="زمینه مالیات ۱۲ ماه اخیر" className="animate-fade-up mb-4">
              <VatBars series={data.series12} selectedKey={monthKey} />
            </ChartCard>
          ) : null}

          <Card className="animate-fade-up">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <GradientIcon icon={Landmark} tone="brand" />
                فاکتورهای {selected?.label ?? data.label} ({faNum(data.summary.invoicesCount)} فاکتور)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {data.rows.length === 0 ? (
                <div className="p-4">
                  <EmptyState icon={Landmark} title="در این دوره فاکتوری صادر نشده" description="با صدور فاکتور در این ماه، ردیف‌های اظهارنامه اینجا ساخته می‌شوند." />
                </div>
              ) : (
                <div className="max-h-96 overflow-y-auto scroll-slim">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 hover:bg-muted/50">
                        <TableHead className="text-start text-xs text-muted-foreground">شماره</TableHead>
                        <TableHead className="text-start text-xs text-muted-foreground">مشتری</TableHead>
                        <TableHead className="hidden text-start text-xs text-muted-foreground sm:table-cell">وضعیت</TableHead>
                        <TableHead className="text-start text-xs text-muted-foreground">پایه</TableHead>
                        <TableHead className="text-start text-xs text-muted-foreground">مالیات</TableHead>
                        <TableHead className="hidden text-start text-xs text-muted-foreground md:table-cell">کل</TableHead>
                        <TableHead className="hidden text-start text-xs text-muted-foreground md:table-cell">مؤدیان</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.rows.map((r) => (
                        <TableRow key={r.id} className="hover:bg-muted/40">
                          <TableCell className="font-bold">{r.number !== null ? faNum(r.number) : '—'}</TableCell>
                          <TableCell className="whitespace-nowrap text-sm">{r.customerName}</TableCell>
                          <TableCell className="hidden sm:table-cell">
                            <StatusBadge status={r.status} />
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-sm">{formatToman(r.subtotal)}</TableCell>
                          <TableCell className="whitespace-nowrap text-sm font-bold">{formatToman(r.taxAmount)}</TableCell>
                          <TableCell className="hidden whitespace-nowrap text-sm md:table-cell">{formatToman(r.total)}</TableCell>
                          <TableCell className="hidden md:table-cell">
                            <span className="font-mono text-[11px]" dir="ltr">
                              {r.moadianRef ?? '—'}
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </>
  )
}

// ─── تب ۳: سود و زیان + هزینه‌ها (دلتا ۵.۰-۴ + نمودار نسخه ۶.۰) ───
function PnlTab({ me }: { me: Me }) {
  const canManage = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'OPERATOR'].includes(me.org?.role ?? '')
  const canDelete = ['OWNER', 'ADMIN', 'ACCOUNTANT'].includes(me.org?.role ?? '')

  const months = useMemo(() => last12Months().reverse(), [])
  const [monthKey, setMonthKey] = useState<string>(months[0]?.key ?? '')
  const [pnl, setPnl] = useState<PnlReport | null>(null)
  const [expenses, setExpenses] = useState<ExpensesResponse | null>(null)
  const [loading, setLoading] = useState(true)

  // دیالوگ هزینه
  const [expOpen, setExpOpen] = useState(false)
  const [expTitle, setExpTitle] = useState('')
  const [expCategory, setExpCategory] = useState<string>('OTHER')
  const [expAmount, setExpAmount] = useState('')
  const [expNote, setExpNote] = useState('')
  const [expSaving, setExpSaving] = useState(false)

  const load = useCallback(async (key: string) => {
    setLoading(true)
    try {
      const [p, ex] = await Promise.all([
        api.get<PnlReport>(`/api/reports/pnl?month=${encodeURIComponent(key)}`),
        api.get<ExpensesResponse>(`/api/expenses?month=${encodeURIComponent(key)}`),
      ])
      setPnl(p)
      setExpenses(ex)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای بارگذاری گزارش سود و زیان')
      setPnl(null)
      setExpenses(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (monthKey) load(monthKey)
  }, [monthKey, load])

  const submitExpense = async () => {
    const amount = parseAmount(expAmount)
    if (!expTitle.trim()) {
      toast.error('عنوان هزینه الزامی است')
      return
    }
    if (amount === null) {
      toast.error('مبلغ هزینه نامعتبر است')
      return
    }
    setExpSaving(true)
    try {
      // تاریخ هزینه: در پنجره دوره انتخابی — برای هم‌خوانی گزارش
      const w = months.find((m) => m.key === monthKey)
      const spentAt = w ? new Date(Math.min(Date.now(), w.end.getTime() - 1)).toISOString() : new Date().toISOString()
      await api.post('/api/expenses', {
        title: expTitle.trim(),
        category: expCategory,
        amount,
        spentAt,
        note: expNote.trim() || null,
      })
      toast.success('هزینه ثبت شد')
      setExpOpen(false)
      setExpTitle('')
      setExpAmount('')
      setExpNote('')
      load(monthKey)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ثبت هزینه')
    } finally {
      setExpSaving(false)
    }
  }

  const removeExpense = async (ex: Expense) => {
    try {
      await api.del(`/api/expenses/${ex.id}`)
      toast.success('هزینه حذف شد')
      load(monthKey)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای حذف هزینه')
    }
  }

  const selected = months.find((m) => m.key === monthKey)

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select value={monthKey} onValueChange={setMonthKey}>
          <SelectTrigger className="w-56" aria-label="انتخاب دوره">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-56">
            {months.map((m) => (
              <SelectItem key={m.key} value={m.key}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {canManage ? (
          <Button onClick={() => setExpOpen(true)}>
            <Plus className="h-4 w-4" />
            ثبت هزینه
          </Button>
        ) : null}
      </div>

      {loading || pnl === null ? (
        <Loading label="در حال محاسبه سود و زیان..." />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MiniKpi icon={TrendingUp} tone="emerald" label={`درآمد ${pnl.label}`} delay="0ms">
              <span className="font-extrabold">
                <Money value={pnl.summary.revenue} />
              </span>
            </MiniKpi>
            <MiniKpi icon={TrendingDown} tone="rose" label="هزینه‌ها" delay="80ms">
              <span className="font-extrabold">
                <Money value={pnl.summary.expenses} />
              </span>
            </MiniKpi>
            <MiniKpi icon={PiggyBank} tone={pnl.summary.profit >= 0 ? 'brand' : 'rose'} label="سود خالص" delay="160ms">
              <span className={`font-extrabold ${pnl.summary.profit < 0 ? 'text-rose-600 dark:text-rose-400' : ''}`}>
                <Money value={pnl.summary.profit} />
              </span>
            </MiniKpi>
            <MiniKpi icon={Percent} tone="amber" label="حاشیه سود" delay="240ms">
              <span className="font-extrabold">{pnl.summary.marginPct !== null ? `${faNum(pnl.summary.marginPct)}٪` : '—'}</span>
            </MiniKpi>
          </div>

          {/* نمودار هوشمند سود و زیان — ستون درآمد/هزینه + خط سود */}
          <ChartCard icon={BarChart3} title="نمودار سود و زیان (۱۲ ماه اخیر)" className="animate-fade-up mb-4">
            <PnlComposed series={pnl.series} />
          </ChartCard>

          {/* تفکیک دسته هزینه — حلقه شعاعی تعاملی */}
          <ChartCard
            icon={Receipt}
            title={`تفکیک دسته‌های هزینه — ${selected?.label ?? pnl.label}`}
            className="animate-fade-up mb-4"
            delay="80ms"
          >
            <ExpenseRadial categories={pnl.categories} />
          </ChartCard>

          {/* سری ۱۲ ماهه */}
          <Card className="animate-fade-up mb-4">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <GradientIcon icon={BarChart3} tone="brand" />
                سود ماهانه (۱۲ ماه اخیر)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="max-h-72 overflow-y-auto scroll-slim">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead className="text-start text-xs text-muted-foreground">ماه</TableHead>
                      <TableHead className="text-start text-xs text-muted-foreground">درآمد</TableHead>
                      <TableHead className="text-start text-xs text-muted-foreground">هزینه</TableHead>
                      <TableHead className="text-start text-xs text-muted-foreground">سود</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pnl.series.map((s) => (
                      <TableRow key={s.key} className="hover:bg-muted/40">
                        <TableCell className="whitespace-nowrap font-medium">{s.label}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm">{formatToman(s.revenue)}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm">{formatToman(s.expenses)}</TableCell>
                        <TableCell className={`whitespace-nowrap text-sm font-bold ${s.profit < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                          {formatToman(s.profit)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          {/* فهرست هزینه‌های دوره + حذف */}
          <Card className="animate-fade-up">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <GradientIcon icon={Wallet2} tone="amber" />
                هزینه‌های ثبت‌شده این دوره ({faNum(expenses?.count ?? 0)})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(expenses?.expenses ?? []).length === 0 ? (
                <div className="p-4">
                  <EmptyState icon={Wallet2} title="هزینه‌ای در این دوره نیست" description="از دکمه «ثبت هزینه» رکوردهای این ماه را اضافه کنید." />
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto scroll-slim">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 hover:bg-muted/50">
                        <TableHead className="text-start text-xs text-muted-foreground">عنوان</TableHead>
                        <TableHead className="hidden text-start text-xs text-muted-foreground sm:table-cell">دسته</TableHead>
                        <TableHead className="text-start text-xs text-muted-foreground">مبلغ</TableHead>
                        <TableHead className="hidden text-start text-xs text-muted-foreground md:table-cell">تاریخ</TableHead>
                        <TableHead className="text-start text-xs text-muted-foreground"> </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(expenses?.expenses ?? []).map((ex) => (
                        <TableRow key={ex.id} className="hover:bg-muted/40">
                          <TableCell>
                            <p className="text-sm font-bold">{ex.title}</p>
                            {ex.note ? <p className="mt-0.5 text-[11px] text-muted-foreground">{ex.note}</p> : null}
                          </TableCell>
                          <TableCell className="hidden whitespace-nowrap text-sm sm:table-cell">{EXPENSE_CATEGORY[ex.category] ?? ex.category}</TableCell>
                          <TableCell className="whitespace-nowrap text-sm font-bold">{formatToman(ex.amount)}</TableCell>
                          <TableCell className="hidden whitespace-nowrap text-sm md:table-cell" dir="auto">
                            {new Date(ex.spentAt).toLocaleDateString('fa-IR')}
                          </TableCell>
                          <TableCell>
                            {canDelete ? (
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-rose-600 dark:text-rose-400" onClick={() => removeExpense(ex)} aria-label="حذف هزینه">
                                <Wallet2 className="h-4 w-4" />
                              </Button>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* دیالوگ ثبت هزینه */}
      <Dialog open={expOpen} onOpenChange={setExpOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>ثبت هزینه جدید</DialogTitle>
            <DialogDescription>هزینه در دوره انتخابی ({selected?.label}) ثبت می‌شود</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label htmlFor="exp-title">عنوان</Label>
              <Input id="exp-title" placeholder="مثلاً اجاره دفتر مهر" value={expTitle} onChange={(e) => setExpTitle(e.target.value)} maxLength={150} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>دسته</Label>
                <Select value={expCategory} onValueChange={setExpCategory}>
                  <SelectTrigger aria-label="دسته هزینه">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-56">
                    {Object.entries(EXPENSE_CATEGORY).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="exp-amount">مبلغ (تومان)</Label>
                <Input id="exp-amount" inputMode="numeric" placeholder="مثلاً ۲٬۰۰۰٬۰۰۰" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="exp-note">یادداشت (اختیاری)</Label>
              <Textarea id="exp-note" value={expNote} onChange={(e) => setExpNote(e.target.value)} maxLength={500} rows={2} />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setExpOpen(false)}>
              انصراف
            </Button>
            <SubmitButton loading={expSaving} onClick={submitExpense}>
              ثبت هزینه
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// ─── نمای ریشه گزارش‌ها ───
export function ReportsView({ me }: { me: Me }) {
  return (
    <div>
      <div className="aurora" aria-hidden />
      <PageHeader title="گزارش‌ها" description="تحلیل فروش و وصول، اظهارنامه مالیات ارزش افزوده و سود و زیان دوره‌ای" />

      <Tabs defaultValue="analytics" className="gap-4">
        <TabsList className="h-10 w-full justify-start overflow-x-auto sm:w-auto">
          <TabsTrigger value="analytics" className="gap-1.5">
            <BarChart3 className="h-4 w-4" />
            تحلیلی
          </TabsTrigger>
          <TabsTrigger value="vat" className="gap-1.5">
            <Landmark className="h-4 w-4" />
            مالیات ارزش افزوده
          </TabsTrigger>
          <TabsTrigger value="pnl" className="gap-1.5">
            <PiggyBank className="h-4 w-4" />
            سود و زیان
          </TabsTrigger>
        </TabsList>

        <TabsContent value="analytics">
          <AnalyticsTab />
        </TabsContent>
        <TabsContent value="vat">
          <VatTab />
        </TabsContent>
        <TabsContent value="pnl">
          <PnlTab me={me} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
