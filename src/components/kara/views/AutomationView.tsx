'use client'

/*
  خودکارسازی فاکتورها (دلتا ۵.۰-۱) — مدیریت برنامه‌های فاکتور تکراری:
  ساخت قالب با دوره‌بندی هفتگی/ماهانه، توقف/ادامه، اجرای در لحظه (مالک/مدیر) و حذف.
  موتور زمان‌بند سرور هر دقیقه سررسیدها را پردازش می‌کند؛ این نما فقط مدیریت است.
*/

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman, parseAmount } from '@/lib/money'
import { RECURRENCE_FREQUENCY, RECURRENCE_LAST_STATUS, WEEKDAYS_FA } from '@/lib/labels'
import { type Me, type Recurrence, type RecurrenceRunResult } from '@/lib/types'
import { CalendarClock, CalendarDays, ListChecks, Pause, Play, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { EmptyState, GradientIcon, Loading, Money, PageHeader, StatusBadge, SubmitButton } from '../bits'

const faNum = (v: number) => v.toLocaleString('fa-IR')

type ItemRow = { description: string; quantity: string; unitPrice: string; discount: string; unit: string }

// مدت‌سنج نمایش روز برنامه — هفتگی: نام روز؛ ماهانه: «روز N ماه»
function scheduleLabel(r: Recurrence): string {
  if (r.frequency === 'WEEKLY') return `هر ${WEEKDAYS_FA[r.dayKey] ?? 'روز'}`
  return `روز ${faNum(r.dayKey)} هر ماه`
}

export function AutomationView({ me }: { me: Me }) {
  const canManage = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'OPERATOR'].includes(me.org?.role ?? '')
  const canRun = ['OWNER', 'ADMIN'].includes(me.org?.role ?? '')

  const [rows, setRows] = useState<Recurrence[] | null>(null)
  const [runResult, setRunResult] = useState<RecurrenceRunResult | null>(null)
  const [running, setRunning] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Recurrence | null>(null)

  // ─── فرم ساخت ───
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([])
  const [title, setTitle] = useState('')
  const [customerId, setCustomerId] = useState<string>('')
  const [frequency, setFrequency] = useState<'WEEKLY' | 'MONTHLY'>('MONTHLY')
  const [dayKey, setDayKey] = useState<string>('1')
  const [autoIssue, setAutoIssue] = useState(true)
  const [items, setItems] = useState<ItemRow[]>([{ description: '', quantity: '1', unitPrice: '', discount: '0', unit: '' }])
  const [saving, setSaving] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const d = await api.get<{ recurrences: Recurrence[] }>('/api/recurrences')
      setRows(d.recurrences)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای بارگذاری برنامه‌ها')
      setRows([])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // مشتری‌ها برای انتخابگر — فقط هنگام باز شدن دیالوگ
  useEffect(() => {
    if (!createOpen) return
    let cancelled = false
    api
      .get<{ customers: { id: string; name: string }[] }>('/api/crm/customers')
      .then((d) => {
        if (!cancelled) setCustomers(d.customers)
      })
      .catch(() => {
        if (!cancelled) setCustomers([])
      })
    return () => {
      cancelled = true
    }
  }, [createOpen])

  const stats = useMemo(() => {
    const list = rows ?? []
    return {
      active: list.filter((r) => r.active && !r.paused).length,
      paused: list.filter((r) => r.paused).length,
      ended: list.filter((r) => !r.active).length,
      monthlyValue: list.filter((r) => r.active && !r.paused && r.frequency === 'MONTHLY').reduce((s, r) => s + r.subtotal, 0),
    }
  }, [rows])

  const resetForm = () => {
    setTitle('')
    setCustomerId('')
    setFrequency('MONTHLY')
    setDayKey('1')
    setAutoIssue(true)
    setItems([{ description: '', quantity: '1', unitPrice: '', discount: '0', unit: '' }])
  }

  const submitCreate = async () => {
    if (!title.trim()) {
      toast.error('عنوان برنامه الزامی است')
      return
    }
    if (!customerId) {
      toast.error('مشتری برنامه را انتخاب کنید')
      return
    }
    const parsedItems: { description: string; quantity: number; unitPrice: number; discount: number; unit?: string }[] = []
    for (const it of items) {
      if (!it.description.trim()) continue
      const price = parseAmount(it.unitPrice)
      const qty = Number(it.quantity)
      const discount = it.discount.trim() === '' ? 0 : Number(it.discount)
      if (price === null) {
        toast.error(`قیمت واحد «${it.description}» نامعتبر است`)
        return
      }
      if (!Number.isInteger(qty) || qty < 1) {
        toast.error(`تعداد «${it.description}» نامعتبر است`)
        return
      }
      if (!Number.isInteger(discount) || discount < 0 || discount > 100) {
        toast.error('تخفیف باید عدد صحیح بین ۰ تا ۱۰۰ باشد')
        return
      }
      parsedItems.push({ description: it.description.trim(), quantity: qty, unitPrice: price, discount, unit: it.unit.trim() || undefined })
    }
    if (parsedItems.length < 1) {
      toast.error('حداقل یک قلم کامل کنید')
      return
    }
    setSaving(true)
    try {
      await api.post('/api/recurrences', {
        title: title.trim(),
        customerId,
        frequency,
        dayKey: Number(dayKey),
        autoIssue,
        items: parsedItems,
      })
      toast.success('برنامه تکراری ساخته شد — در سررسید بعدی اجرا می‌شود')
      setCreateOpen(false)
      resetForm()
      load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ساخت برنامه')
    } finally {
      setSaving(false)
    }
  }

  const togglePause = async (r: Recurrence) => {
    setTogglingId(r.id)
    try {
      await api.patch(`/api/recurrences/${r.id}`, { paused: !r.paused })
      toast.success(r.paused ? 'برنامه ادامه یافت' : 'برنامه موقتاً متوقف شد')
      load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای تغییر وضعیت')
    } finally {
      setTogglingId(null)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    try {
      await api.del(`/api/recurrences/${deleteTarget.id}`)
      toast.success('برنامه حذف شد — فاکتورهای ساخته‌شده قبلی باقی می‌مانند')
      setDeleteTarget(null)
      load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای حذف برنامه')
    }
  }

  const runNow = async () => {
    setRunning(true)
    try {
      const res = await api.post<RecurrenceRunResult>('/api/recurrences/run')
      setRunResult(res)
      if (res.createdInvoiceIds.length > 0) {
        toast.success(`${faNum(res.createdInvoiceIds.length)} فاکتور از سررسیدها ساخته شد`)
      } else if (res.skipped > 0) {
        toast.warning('سررسیدها بدون ساخت فاکتور پردازش شدند (سقف پلن یا پایان دوره)')
      } else {
        toast.info('سررسید بازی‌در انتظاری وجود ندارد')
      }
      load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای اجرای سررسیدها')
    } finally {
      setRunning(false)
    }
  }

  const rowTotal = (list: ItemRow[]) =>
    list.reduce((sum, it) => {
      const price = parseAmount(it.unitPrice)
      const qty = Number(it.quantity)
      const discount = it.discount.trim() === '' ? 0 : Number(it.discount)
      if (price === null || !Number.isInteger(qty) || qty < 1) return sum
      return sum + Math.round(qty * price * (1 - discount / 100))
    }, 0)

  return (
    <div>
      <div className="aurora" aria-hidden />
      <PageHeader title="خودکارسازی" description="فاکتورهای تکراری مانند اجاره، حق اشتراک و قرارداد ماهانه به‌صورت خودکار ساخته می‌شوند">
        {canRun ? (
          <Button variant="outline" onClick={runNow} disabled={running}>
            <RefreshCw className={`h-4 w-4 ${running ? 'animate-spin' : ''}`} />
            {running ? 'در حال اجرا...' : 'اجرا در لحظه'}
          </Button>
        ) : null}
        {canManage ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            برنامه جدید
          </Button>
        ) : null}
      </PageHeader>

      {/* شاخص‌ها */}
      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="card-hover animate-fade-up">
          <CardContent className="flex items-center gap-3 p-4">
            <GradientIcon icon={CalendarClock} tone="brand" />
            <div>
              <p className="text-xs text-muted-foreground">برنامه‌های فعال</p>
              <p className="mt-1 text-lg font-extrabold">{faNum(stats.active)}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="card-hover animate-fade-up" style={{ animationDelay: '60ms' }}>
          <CardContent className="flex items-center gap-3 p-4">
            <GradientIcon icon={Pause} tone="amber" />
            <div>
              <p className="text-xs text-muted-foreground">متوقف‌شده</p>
              <p className="mt-1 text-lg font-extrabold">{faNum(stats.paused)}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="card-hover animate-fade-up" style={{ animationDelay: '120ms' }}>
          <CardContent className="flex items-center gap-3 p-4">
            <GradientIcon icon={CalendarDays} tone="emerald" />
            <div>
              <p className="text-xs text-muted-foreground">ارزش ماهانه برنامه‌ها</p>
              <p className="mt-1 text-lg font-extrabold">
                <Money value={stats.monthlyValue} />
              </p>
            </div>
          </CardContent>
        </Card>
        <Card className="card-hover animate-fade-up" style={{ animationDelay: '180ms' }}>
          <CardContent className="flex items-center gap-3 p-4">
            <GradientIcon icon={ListChecks} tone="rose" />
            <div>
              <p className="text-xs text-muted-foreground">پایان‌یافته</p>
              <p className="mt-1 text-lg font-extrabold">{faNum(stats.ended)}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* نتیجه اجرای در لحظه */}
      {runResult ? (
        <Card className="animate-fade-up mb-4 border-dashed">
          <CardContent className="p-4 text-sm">
            نتیجه آخرین اجرای دستی:{' '}
            <span className="font-bold">{faNum(runResult.processed)}</span> سررسید پردازش شد ·{' '}
            <span className="font-bold text-emerald-600 dark:text-emerald-400">{faNum(runResult.createdInvoiceIds.length)}</span> فاکتور ساخته شد ·{' '}
            <span className="font-bold text-amber-600 dark:text-amber-400">{faNum(runResult.skipped)}</span> پرش ·{' '}
            <span className="font-bold text-rose-600 dark:text-rose-400">{faNum(runResult.errors)}</span> خطا
          </CardContent>
        </Card>
      ) : null}

      {/* فهرست برنامه‌ها */}
      <Card className="animate-fade-up">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2.5 text-base">
            <GradientIcon icon={CalendarClock} tone="brand" />
            برنامه‌های فاکتور تکراری
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {rows === null ? (
            <Loading label="در حال بارگذاری برنامه‌ها..." />
          ) : rows.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={CalendarClock}
                title="هنوز برنامه‌ای نساخته‌اید"
                description="برای درآمدهای ماهانه مثل اجاره یا قرارداد پشتیبانی، برنامه تکراری بسازید تا فاکتورها خودکار صادر شوند."
                action={
                  canManage ? (
                    <Button onClick={() => setCreateOpen(true)}>
                      <Plus className="h-4 w-4" />
                      اولین برنامه
                    </Button>
                  ) : null
                }
              />
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead className="text-start text-xs text-muted-foreground">عنوان</TableHead>
                    <TableHead className="text-start text-xs text-muted-foreground">مشتری</TableHead>
                    <TableHead className="hidden text-start text-xs text-muted-foreground sm:table-cell">برنامه</TableHead>
                    <TableHead className="text-start text-xs text-muted-foreground">مبلغ ماهانه</TableHead>
                    <TableHead className="hidden text-start text-xs text-muted-foreground md:table-cell">سررسید بعد</TableHead>
                    <TableHead className="hidden text-start text-xs text-muted-foreground md:table-cell">آخرین اجرا</TableHead>
                    <TableHead className="text-start text-xs text-muted-foreground">حالت</TableHead>
                    <TableHead className="text-start text-xs text-muted-foreground"> </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id} className="hover:bg-muted/40">
                      <TableCell>
                        <p className="font-bold">{r.title}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {r.autoIssue ? 'صدور خودکار' : 'پیش‌نویس'} · {faNum(r.runCount)} اجرا
                        </p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{r.customer.name}</TableCell>
                      <TableCell className="hidden whitespace-nowrap text-sm sm:table-cell">
                        {scheduleLabel(r)}
                        <span className="ms-2 text-[11px] text-muted-foreground">{RECURRENCE_FREQUENCY[r.frequency] ?? r.frequency}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm font-bold">{formatToman(r.subtotal)}</TableCell>
                      <TableCell className="hidden whitespace-nowrap text-sm md:table-cell" dir="auto">
                        {r.active && !r.paused ? new Date(r.nextRunAt).toLocaleDateString('fa-IR') : '—'}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        {r.lastStatus ? (
                          <StatusBadge status={r.lastStatus === 'OK' ? 'ACTIVE' : r.lastStatus} label={RECURRENCE_LAST_STATUS[r.lastStatus] ?? r.lastStatus} />
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {r.active ? (
                          r.paused ? (
                            <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400">متوقف</Badge>
                          ) : (
                            <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">فعال</Badge>
                          )
                        ) : (
                          <Badge variant="outline" className="border-zinc-500/30 bg-zinc-500/10 text-zinc-600 dark:text-zinc-400">پایان‌یافته</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {canManage && r.active ? (
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => togglePause(r)} disabled={togglingId === r.id} aria-label={r.paused ? 'ادامه برنامه' : 'توقف برنامه'}>
                              {r.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-rose-600 dark:text-rose-400" onClick={() => setDeleteTarget(r)} aria-label="حذف برنامه">
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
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

      {/* دیالوگ ساخت برنامه */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto scroll-slim sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>برنامه فاکتور تکراری جدید</DialogTitle>
            <DialogDescription>در هر سررسید، فاکتور با همین اقلام و مالیات روز ساخته می‌شود</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label htmlFor="rec-title">عنوان برنامه</Label>
              <Input id="rec-title" placeholder="مثلاً اجاره دفتر — شرکت نمونه" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>مشتری</Label>
                <Select value={customerId} onValueChange={setCustomerId}>
                  <SelectTrigger aria-label="انتخاب مشتری">
                    <SelectValue placeholder="انتخاب مشتری" />
                  </SelectTrigger>
                  <SelectContent className="max-h-56">
                    {customers.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label>دوره‌بندی</Label>
                <Select
                  value={frequency}
                  onValueChange={(v) => {
                    setFrequency(v as 'WEEKLY' | 'MONTHLY')
                    setDayKey(v === 'MONTHLY' ? '1' : '0')
                  }}
                >
                  <SelectTrigger aria-label="دوره‌بندی">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MONTHLY">ماهانه</SelectItem>
                    <SelectItem value="WEEKLY">هفتگی</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-2">
              <Label>{frequency === 'WEEKLY' ? 'روز هفته' : 'روز ماه'}</Label>
              {frequency === 'WEEKLY' ? (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                  {Object.entries(WEEKDAYS_FA).map(([k, label]) => (
                    <Button
                      key={k}
                      type="button"
                      variant={dayKey === k ? 'default' : 'outline'}
                      size="sm"
                      className="h-9"
                      onClick={() => setDayKey(k)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              ) : (
                <Select value={dayKey} onValueChange={setDayKey}>
                  <SelectTrigger aria-label="روز ماه">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-56">
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        روز {faNum(d)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* اقلام */}
            <div className="grid gap-2">
              <Label>اقلام قالب</Label>
              <div className="space-y-2">
                {items.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-12 items-center gap-2 rounded-xl border p-2">
                    <Input
                      className="col-span-12 sm:col-span-5"
                      placeholder="شرح قلم"
                      value={item.description}
                      onChange={(e) => {
                        const next = [...items]
                        next[idx] = { ...next[idx], description: e.target.value }
                        setItems(next)
                      }}
                      maxLength={200}
                      aria-label="شرح قلم"
                    />
                    <Input
                      className="col-span-3 sm:col-span-1"
                      type="number"
                      min="1"
                      placeholder="تعداد"
                      value={item.quantity}
                      onChange={(e) => {
                        const next = [...items]
                        next[idx] = { ...next[idx], quantity: e.target.value }
                        setItems(next)
                      }}
                      aria-label="تعداد"
                    />
                    <Input
                      className="col-span-5 sm:col-span-2"
                      placeholder="قیمت واحد"
                      inputMode="numeric"
                      value={item.unitPrice}
                      onChange={(e) => {
                        const next = [...items]
                        next[idx] = { ...next[idx], unitPrice: e.target.value }
                        setItems(next)
                      }}
                      aria-label="قیمت واحد"
                    />
                    <Input
                      className="col-span-2 sm:col-span-1"
                      type="number"
                      min="0"
                      max="100"
                      placeholder="٪ تخفیف"
                      value={item.discount}
                      onChange={(e) => {
                        const next = [...items]
                        next[idx] = { ...next[idx], discount: e.target.value }
                        setItems(next)
                      }}
                      aria-label="درصد تخفیف"
                    />
                    <Input
                      className="col-span-2 sm:col-span-2"
                      placeholder="واحد"
                      value={item.unit}
                      onChange={(e) => {
                        const next = [...items]
                        next[idx] = { ...next[idx], unit: e.target.value }
                        setItems(next)
                      }}
                      maxLength={30}
                      aria-label="واحد"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="col-span-12 mx-auto h-8 w-8 text-rose-600 sm:col-span-1 dark:text-rose-400"
                      onClick={() => setItems(items.filter((_, i) => i !== idx))}
                      disabled={items.length === 1}
                      aria-label="حذف قلم"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setItems([...items, { description: '', quantity: '1', unitPrice: '', discount: '0', unit: '' }])}
                  disabled={items.length >= 50}
                >
                  <Plus className="h-4 w-4" />
                  افزودن قلم
                </Button>
                <p className="text-sm text-muted-foreground">
                  جمع اقلام: <span className="font-bold text-foreground">{formatToman(rowTotal(items))}</span> تومان
                </p>
              </div>
            </div>

            {/* صدور خودکار */}
            <div className="flex items-center justify-between rounded-xl border p-3">
              <div>
                <Label htmlFor="rec-auto">صدور خودکار</Label>
                <p className="mt-0.5 text-xs text-muted-foreground">روشن: فاکتور صادرشده با شماره ساخته می‌شود؛ خاموش: فقط پیش‌نویس</p>
              </div>
              <Switch id="rec-auto" checked={autoIssue} onCheckedChange={setAutoIssue} />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              انصراف
            </Button>
            <SubmitButton loading={saving} onClick={submitCreate}>
              ذخیره برنامه
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* تایید حذف */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>حذف برنامه «{deleteTarget?.title}»؟</AlertDialogTitle>
            <AlertDialogDescription>
              برنامه دیگر اجرا نمی‌شود اما فاکتورهای ساخته‌شده قبلی باقی می‌مانند. این اقدام بازگشت‌پذیر نیست.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>انصراف</AlertDialogCancel>
            <AlertDialogAction className="bg-rose-600 text-white hover:bg-rose-700" onClick={confirmDelete}>
              حذف برنامه
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
