'use client'

/*
  مدیریت چک‌ها (دلتا ۵.۰-۵) — دریافتی/پرداختنی با ماشین وضعیت:
  IN_HAND → CLEARED | BOUNCED | CANCELED (نهایی)؛ خلاصه نقدینگی + فهرست سررسید نزدیک.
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
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman, parseAmount } from '@/lib/money'
import { CHEQUE_STATUS } from '@/lib/labels'
import { type Cheque, type ChequesResponse, type Me } from '@/lib/types'
import { ArrowDownLeft, ArrowUpRight, BadgeAlert, Banknote, CalendarClock, Landmark, Wallet2 } from 'lucide-react'
import { EmptyState, GradientIcon, Loading, Money, PageHeader, StatusBadge, SubmitButton } from '../bits'

const faNum = (v: number) => v.toLocaleString('fa-IR')

// فاصله تا سررسید به روز — منفی یعنی سررسید گذشته
function daysUntil(dueDate: string): number {
  return Math.ceil((new Date(dueDate).getTime() - Date.now()) / 86_400_000)
}

type Direction = 'RECEIVED' | 'ISSUED'

export function ChequesView({ me }: { me: Me }) {
  const canManage = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'OPERATOR'].includes(me.org?.role ?? '')
  const canDelete = ['OWNER', 'ADMIN', 'ACCOUNTANT'].includes(me.org?.role ?? '')

  const [data, setData] = useState<ChequesResponse | null>(null)
  const [filter, setFilter] = useState<'ALL' | 'IN_HAND' | 'CLEARED' | 'BOUNCED' | 'CANCELED'>('ALL')
  const [direction, setDirection] = useState<'ALL' | Direction>('ALL')
  const [createOpen, setCreateOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  // فرم ثبت چک
  const [dir, setDir] = useState<Direction>('RECEIVED')
  const [partyName, setPartyName] = useState('')
  const [customerId, setCustomerId] = useState<string>('none')
  const [amount, setAmount] = useState('')
  const [bankName, setBankName] = useState('')
  const [chequeNo, setChequeNo] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([])

  const load = useCallback(async () => {
    try {
      const d = await api.get<ChequesResponse>('/api/cheques')
      setData(d)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای بارگذاری چک‌ها')
      setData({ cheques: [], summary: { inHandTotal: 0, inHandCount: 0, receivedInHandTotal: 0, receivedInHandCount: 0, issuedInHandTotal: 0, issuedInHandCount: 0, dueIn30Total: 0, dueIn30Count: 0, bouncedTotal: 0, bouncedCount: 0 } })
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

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

  const filtered = useMemo(() => {
    const list = data?.cheques ?? []
    return list.filter(
      (c) =>
        (filter === 'ALL' || c.status === filter) &&
        (direction === 'ALL' || c.direction === direction),
    )
  }, [data, filter, direction])

  const openCreate = (d: Direction) => {
    setDir(d)
    setPartyName('')
    setCustomerId('none')
    setAmount('')
    setBankName('')
    setChequeNo('')
    setDueDate('')
    setNote('')
    setCreateOpen(true)
  }

  const submitCreate = async () => {
    const parsed = parseAmount(amount)
    if (!partyName.trim()) {
      toast.error('نام طرف حساب الزامی است')
      return
    }
    if (parsed === null) {
      toast.error('مبلغ چک نامعتبر است')
      return
    }
    if (!bankName.trim() || !chequeNo.trim()) {
      toast.error('نام بانک و شماره چک الزامی است')
      return
    }
    if (!dueDate) {
      toast.error('تاریخ سررسید الزامی است')
      return
    }
    const due = new Date(dueDate)
    if (Number.isNaN(due.getTime())) {
      toast.error('تاریخ سررسید نامعتبر است')
      return
    }
    setSaving(true)
    try {
      await api.post('/api/cheques', {
        direction: dir,
        partyName: partyName.trim(),
        customerId: customerId === 'none' ? null : customerId,
        amount: parsed,
        bankName: bankName.trim(),
        chequeNo: chequeNo.trim(),
        dueDate: due.toISOString(),
        note: note.trim() || null,
      })
      toast.success('چک ثبت شد')
      setCreateOpen(false)
      load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ثبت چک')
    } finally {
      setSaving(false)
    }
  }

  const transition = async (c: Cheque, status: string) => {
    setBusyId(c.id)
    try {
      await api.patch(`/api/cheques/${c.id}`, { status })
      toast.success(`وضعیت چک به «${CHEQUE_STATUS[status] ?? status}» تغییر کرد`)
      load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای تغییر وضعیت')
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (c: Cheque) => {
    setBusyId(c.id)
    try {
      await api.del(`/api/cheques/${c.id}`)
      toast.success('چک حذف شد')
      load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای حذف چک')
    } finally {
      setBusyId(null)
    }
  }

  const s = data?.summary
  const now = Date.now()

  return (
    <div>
      <div className="aurora" aria-hidden />
      <PageHeader title="چک‌ها" description="مدیریت چک‌های دریافتی و پرداختنی با ماشین وضعیت وصول/برگشت/ابطال">
        {canManage ? (
          <>
            <Button variant="outline" onClick={() => openCreate('ISSUED')}>
              <ArrowUpRight className="h-4 w-4" />
              چک پرداختنی
            </Button>
            <Button onClick={() => openCreate('RECEIVED')}>
              <ArrowDownLeft className="h-4 w-4" />
              چک دریافتی
            </Button>
          </>
        ) : null}
      </PageHeader>

      {/* خلاصه نقدینگی */}
      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="card-hover animate-fade-up">
          <CardContent className="flex items-center gap-3 p-4">
            <GradientIcon icon={ArrowDownLeft} tone="emerald" />
            <div>
              <p className="text-xs text-muted-foreground">دریافتی در دست</p>
              <p className="mt-1 text-lg font-extrabold">
                <Money value={s?.receivedInHandTotal ?? 0} />
              </p>
              <p className="text-[11px] text-muted-foreground">{faNum(s?.receivedInHandCount ?? 0)} چک</p>
            </div>
          </CardContent>
        </Card>
        <Card className="card-hover animate-fade-up" style={{ animationDelay: '60ms' }}>
          <CardContent className="flex items-center gap-3 p-4">
            <GradientIcon icon={ArrowUpRight} tone="rose" />
            <div>
              <p className="text-xs text-muted-foreground">پرداختنی در دست (تعهد)</p>
              <p className="mt-1 text-lg font-extrabold">
                <Money value={s?.issuedInHandTotal ?? 0} />
              </p>
              <p className="text-[11px] text-muted-foreground">{faNum(s?.issuedInHandCount ?? 0)} چک</p>
            </div>
          </CardContent>
        </Card>
        <Card className="card-hover animate-fade-up" style={{ animationDelay: '120ms' }}>
          <CardContent className="flex items-center gap-3 p-4">
            <GradientIcon icon={CalendarClock} tone="amber" />
            <div>
              <p className="text-xs text-muted-foreground">سررسید ۳۰ روز آینده</p>
              <p className="mt-1 text-lg font-extrabold">
                <Money value={s?.dueIn30Total ?? 0} />
              </p>
              <p className="text-[11px] text-muted-foreground">{faNum(s?.dueIn30Count ?? 0)} چک</p>
            </div>
          </CardContent>
        </Card>
        <Card className="card-hover animate-fade-up" style={{ animationDelay: '180ms' }}>
          <CardContent className="flex items-center gap-3 p-4">
            <GradientIcon icon={BadgeAlert} tone="rose" />
            <div>
              <p className="text-xs text-muted-foreground">برگشتی‌ها</p>
              <p className="mt-1 text-lg font-extrabold">
                <Money value={s?.bouncedTotal ?? 0} />
              </p>
              <p className="text-[11px] text-muted-foreground">{faNum(s?.bouncedCount ?? 0)} چک</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* فیلترها */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
          <TabsList className="h-9">
            <TabsTrigger value="ALL" className="text-xs">همه</TabsTrigger>
            <TabsTrigger value="IN_HAND" className="text-xs">در دست</TabsTrigger>
            <TabsTrigger value="CLEARED" className="text-xs">وصول‌شده</TabsTrigger>
            <TabsTrigger value="BOUNCED" className="text-xs">برگشتی</TabsTrigger>
            <TabsTrigger value="CANCELED" className="text-xs">ابطال‌شده</TabsTrigger>
          </TabsList>
        </Tabs>
        <Tabs value={direction} onValueChange={(v) => setDirection(v as typeof direction)}>
          <TabsList className="h-9">
            <TabsTrigger value="ALL" className="text-xs">هر دو جهت</TabsTrigger>
            <TabsTrigger value="RECEIVED" className="text-xs">دریافتی</TabsTrigger>
            <TabsTrigger value="ISSUED" className="text-xs">پرداختنی</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* فهرست چک‌ها */}
      <Card className="animate-fade-up">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2.5 text-base">
            <GradientIcon icon={Landmark} tone="brand" />
            فهرست چک‌ها ({faNum(filtered.length)})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {data === null ? (
            <Loading label="در حال بارگذاری چک‌ها..." />
          ) : filtered.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={Banknote}
                title="چکی با این فیلترها یافت نشد"
                description="چک‌های دریافتی و پرداختنی را با سررسید و بانک ثبت کنید تا برنامه نقدینگی دقیقی داشته باشید."
              />
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead className="text-start text-xs text-muted-foreground">جهت</TableHead>
                    <TableHead className="text-start text-xs text-muted-foreground">طرف حساب</TableHead>
                    <TableHead className="text-start text-xs text-muted-foreground">مبلغ</TableHead>
                    <TableHead className="hidden text-start text-xs text-muted-foreground sm:table-cell">بانک / شماره</TableHead>
                    <TableHead className="text-start text-xs text-muted-foreground">سررسید</TableHead>
                    <TableHead className="text-start text-xs text-muted-foreground">وضعیت</TableHead>
                    <TableHead className="text-start text-xs text-muted-foreground"> </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((c) => {
                    const days = daysUntil(c.dueDate)
                    const urgent = c.status === 'IN_HAND' && days <= 7
                    return (
                      <TableRow key={c.id} className={urgent ? 'bg-amber-500/5 hover:bg-amber-500/10' : 'hover:bg-muted/40'}>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              c.direction === 'RECEIVED'
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400'
                            }
                          >
                            {c.direction === 'RECEIVED' ? 'دریافتی' : 'پرداختنی'}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <p className="font-bold">{c.partyName}</p>
                          {c.customer ? <p className="mt-0.5 text-[11px] text-muted-foreground">مشتری: {c.customer.name}</p> : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-bold">{formatToman(c.amount)}</TableCell>
                        <TableCell className="hidden whitespace-nowrap text-sm sm:table-cell">
                          {c.bankName}
                          <span className="ms-1 font-mono text-[11px] text-muted-foreground" dir="ltr">{c.chequeNo}</span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm" dir="auto">
                          {new Date(c.dueDate).toLocaleDateString('fa-IR')}
                          {c.status === 'IN_HAND' ? (
                            <span className={`ms-1 text-[11px] ${days < 0 ? 'text-rose-600 dark:text-rose-400' : days <= 7 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`}>
                              {days < 0 ? `(سررسید ${faNum(Math.abs(days))} روز قبل)` : days === 0 ? '(امروز سررسید می‌شود)' : `(${faNum(days)} روز باقی)`}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={c.status} label={CHEQUE_STATUS[c.status] ?? c.status} />
                        </TableCell>
                        <TableCell>
                          {canManage && c.status === 'IN_HAND' ? (
                            <div className="flex items-center gap-1">
                              <Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-emerald-600 dark:text-emerald-400" onClick={() => transition(c, 'CLEARED')} disabled={busyId === c.id}>
                                وصول
                              </Button>
                              <Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-amber-600 dark:text-amber-400" onClick={() => transition(c, 'BOUNCED')} disabled={busyId === c.id}>
                                برگشت
                              </Button>
                              <Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-zinc-600 dark:text-zinc-400" onClick={() => transition(c, 'CANCELED')} disabled={busyId === c.id}>
                                ابطال
                              </Button>
                              {canDelete ? (
                                <Button variant="ghost" size="icon" className="h-8 w-8 text-rose-600 dark:text-rose-400" onClick={() => remove(c)} disabled={busyId === c.id} aria-label="حذف چک">
                                  <Wallet2 className="h-4 w-4" />
                                </Button>
                              ) : null}
                            </div>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* دیالوگ ثبت چک */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto scroll-slim sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>ثبت چک {dir === 'RECEIVED' ? 'دریافتی' : 'پرداختنی'}</DialogTitle>
            <DialogDescription>چک در وضعیت «در دست» ثبت می‌شود و پس از وصول یا برگشت، وضعیت نهایی می‌گیرد</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-2">
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant={dir === 'RECEIVED' ? 'default' : 'outline'} onClick={() => setDir('RECEIVED')} className="h-10">
                <ArrowDownLeft className="h-4 w-4" />
                دریافتی
              </Button>
              <Button type="button" variant={dir === 'ISSUED' ? 'default' : 'outline'} onClick={() => setDir('ISSUED')} className="h-10">
                <ArrowUpRight className="h-4 w-4" />
                پرداختنی
              </Button>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="chq-party">نام طرف حساب</Label>
              <Input id="chq-party" placeholder={dir === 'RECEIVED' ? 'نام مشتری صادرکننده' : 'نام دریافت‌کننده / تامین‌کننده'} value={partyName} onChange={(e) => setPartyName(e.target.value)} maxLength={120} />
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="chq-amount">مبلغ (تومان)</Label>
                <Input id="chq-amount" inputMode="numeric" placeholder="مثلاً ۵٬۰۰۰٬۰۰۰" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="chq-due">تاریخ سررسید</Label>
                <Input id="chq-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="chq-bank">بانک</Label>
                <Input id="chq-bank" placeholder="مثلاً ملت" value={bankName} onChange={(e) => setBankName(e.target.value)} maxLength={80} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="chq-no">شماره چک</Label>
                <Input id="chq-no" placeholder="مثلاً CH-1402" value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} maxLength={40} dir="ltr" />
              </div>
            </div>

            <div className="grid gap-2">
              <Label>پیوند به مشتری (اختیاری)</Label>
              <Select value={customerId} onValueChange={setCustomerId}>
                <SelectTrigger aria-label="پیوند مشتری">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  <SelectItem value="none">بدون پیوند</SelectItem>
                  {customers.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="chq-note">یادداشت (اختیاری)</Label>
              <Textarea id="chq-note" placeholder="مثلاً قسط اول قرارداد شماره ۱۲" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              انصراف
            </Button>
            <SubmitButton loading={saving} onClick={submitCreate}>
              ثبت چک
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
