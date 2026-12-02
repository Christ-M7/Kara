'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { calcTax, formatDateFa, formatToman, parseAmount } from '@/lib/money'
import { INVOICE_STATUS } from '@/lib/labels'
import { type Customer, type Invoice, type Me } from '@/lib/types'
import { type LucideIcon } from 'lucide-react'
import { CircleCheck, FileCheck2, FilePlus, FileText, Plus, Printer, Search, Send, Trash2 } from 'lucide-react'
import { EmptyState, GradientIcon, Loading, Money, PageHeader, StatusBadge, SubmitButton } from '../bits'
import { InvoicePrint } from '../InvoicePrint'

type ItemRow = { description: string; quantity: string; unitPrice: string }

const EDIT_INVOICE_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']
const PAY_INVOICE_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT']

// فرمت عدد فارسی — برای شاخص‌های نمایشی
const faNum = (v: number) => v.toLocaleString('fa-IR')

// کارت کوچک شاخص (KPI) — فقط نمایشی؛ داده‌ها از همان state فاکتورها محاسبه می‌شوند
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

// جریان کامل فاکتور: ایجاد پیش‌نویس → صدور → ارسال به مؤدیان → ثبت پرداخت مشتری
// دلتا ۳.۰-۱: جستجوی هوشمند لیست + باز شدن مستقیم از پالت فرمان
// دلتا ۳.۰-۲: چاپ/PDF سند رسمی فاکتور
export function InvoicesView({
  me,
  onRefreshMe,
  focusInvoiceId = null,
  onFocusConsumed,
}: {
  me: Me
  onRefreshMe: () => Promise<void>
  focusInvoiceId?: string | null
  onFocusConsumed?: () => void
}) {
  const [invoices, setInvoices] = useState<Invoice[] | null>(null)
  const [statusFilter, setStatusFilter] = useState<string>('ALL')
  const [q, setQ] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [detail, setDetail] = useState<Invoice | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [printInvoice, setPrintInvoice] = useState<Invoice | null>(null)

  const canEdit = EDIT_INVOICE_ROLES.includes(me.org?.role ?? '')
  const canPay = PAY_INVOICE_ROLES.includes(me.org?.role ?? '')
  const taxRate = me.taxRate

  const load = useCallback(async () => {
    try {
      const suffix = statusFilter === 'ALL' ? '' : `?status=${statusFilter}`
      const data = await api.get<{ invoices: Invoice[] }>(`/api/invoices${suffix}`)
      setInvoices(data.invoices)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      setInvoices([])
    }
  }, [statusFilter])

  useEffect(() => {
    load()
  }, [load])

  // شاخص‌های نمایشی — بدون API جدید، صرفاً از لیست فعلی (همان state) محاسبه می‌شود
  const kpis = useMemo(() => {
    const list = invoices ?? []
    const now = new Date()
    let thisMonth = 0
    let issuedTotal = 0
    let paidTotal = 0
    for (const inv of list) {
      const d = new Date(inv.createdAt)
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) thisMonth++
      // صادرشده شامل وضعیت‌های قبل از تسویه است (صادرشده/ارسال به مؤدیان)
      if (inv.status === 'ISSUED' || inv.status === 'SENT') issuedTotal += inv.total
      if (inv.status === 'PAID') paidTotal += inv.total
    }
    return { thisMonth, issuedTotal, paidTotal }
  }, [invoices])

  const openDetail = async (id: string) => {
    setDetailLoading(true)
    try {
      const data = await api.get<{ invoice: Invoice }>(`/api/invoices/${id}`)
      setDetail(data.invoice)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setDetailLoading(false)
    }
  }

  // مصرف فوکوس جستجوی سراسری — باز شدن مستقیم جزئیات فاکتور هدف
  const focusHandledRef = useRef(false)
  useEffect(() => {
    if (!focusInvoiceId || invoices === null || focusHandledRef.current) return
    focusHandledRef.current = true
    void openDetail(focusInvoiceId).finally(() => onFocusConsumed?.())
     
  }, [focusInvoiceId, invoices])

  // چاپ — پس از mount سند، دیالوگ چاپ مرورگر باز می‌شود؛ پس از پایان، سند حذف می‌شود
  // گارد ایمنی: اگر afterprint فعال نشد (مثلاً لغو در برخی مرورگرها)، پس از ۶۰ ثانیه پاک می‌شود
  useEffect(() => {
    if (!printInvoice) return
    const timer = setTimeout(() => window.print(), 120)
    const after = () => setPrintInvoice(null)
    const safety = setTimeout(() => setPrintInvoice(null), 60_000)
    window.addEventListener('afterprint', after)
    return () => {
      clearTimeout(timer)
      clearTimeout(safety)
      window.removeEventListener('afterprint', after)
    }
  }, [printInvoice])

  // فیلتر هوشمند سمت کلاینت — شماره فاکتور، نام مشتری یا مبلغ
  const visibleInvoices = useMemo(() => {
    const list = invoices ?? []
    const term = q.trim()
    if (!term) return list
    const digits = term.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    const needle = term.toLowerCase()
    return list.filter((inv) => {
      if (inv.number !== null && (String(inv.number).includes(digits) || inv.number.toLocaleString('fa-IR').includes(term))) return true
      if (inv.customer.name.toLowerCase().includes(needle)) return true
      if (String(inv.total).includes(digits)) return true
      return false
    })
  }, [invoices, q])

  const action = async (path: string, successMsg: string) => {
    setActionLoading(path)
    try {
      await api.post(path)
      toast.success(successMsg)
      const fresh = detail ? await api.get<{ invoice: Invoice }>(`/api/invoices/${detail.id}`) : null
      if (fresh) setDetail(fresh.invoice)
      await load()
      await onRefreshMe()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setActionLoading(null)
    }
  }

  return (
    <div>
      {/* صحنه آرورا — هاله پس‌زمینه مختص این نما */}
      <div className="aurora" aria-hidden />

      <PageHeader title="فاکتورها" description="ایجاد، صدور و ارسال فاکتور با نرخ مالیات قابل‌تنظیم">
        <div className="relative">
          <Search className="absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="جستجوی شماره، مشتری یا مبلغ…"
            className="w-56 pe-9 glass"
            aria-label="جستجوی فاکتور"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-40" aria-label="فیلتر وضعیت">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">همه وضعیت‌ها</SelectItem>
            {Object.entries(INVOICE_STATUS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {canEdit ? (
          <Button onClick={() => setNewOpen(true)}>
            <FilePlus className="me-2 h-4 w-4" />
            فاکتور جدید
          </Button>
        ) : null}
      </PageHeader>

      {invoices === null ? (
        <Loading />
      ) : visibleInvoices.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={q ? 'فاکتوری با این مشخصات یافت نشد' : statusFilter === 'ALL' ? 'هنوز فاکتوری ثبت نشده است' : 'فاکتوری با این وضعیت یافت نشد'}
          description="اولین فاکتور را بسازید: مشتری را انتخاب کنید، اقلام را وارد کنید و مالیات به‌صورت خودکار محاسبه می‌شود."
          action={
            canEdit ? (
              <Button onClick={() => setNewOpen(true)}>
                <FilePlus className="me-2 h-4 w-4" />
                ساخت اولین فاکتور
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          {/* ردیف سه کارت شاخص — فاکتور ماه، جمع صادرشده، جمع پرداخت‌شده */}
          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MiniKpi icon={FileText} tone="brand" label="فاکتورهای این ماه" delay="0ms">
              <span className="font-extrabold">{faNum(kpis.thisMonth)}</span>
              <span className="ms-1 text-xs font-normal text-muted-foreground">فاکتور</span>
            </MiniKpi>
            <MiniKpi icon={FileCheck2} tone="brand" label="جمع فاکتورهای صادرشده" delay="80ms">
              <span className="font-extrabold">{formatToman(kpis.issuedTotal)}</span>
              <span className="ms-1 text-xs font-normal text-muted-foreground">تومان</span>
            </MiniKpi>
            <MiniKpi icon={CircleCheck} tone="emerald" label="جمع پرداخت‌شده" delay="160ms">
              <span className="font-extrabold">{formatToman(kpis.paidTotal)}</span>
              <span className="ms-1 text-xs font-normal text-muted-foreground">تومان</span>
            </MiniKpi>
          </div>

          <Card className="animate-fade-up">
            <CardContent className="p-0">
              <div className="max-h-96 overflow-y-auto scroll-slim">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead className="text-start text-muted-foreground text-xs">شماره</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">مشتری</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">مبلغ کل</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">وضعیت</TableHead>
                      <TableHead className="hidden text-start text-muted-foreground text-xs md:table-cell">تاریخ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleInvoices.map((inv) => (
                      <TableRow
                        key={inv.id}
                        className="cursor-pointer hover:bg-muted/40"
                        onClick={() => openDetail(inv.id)}
                        aria-label={`جزئیات فاکتور ${inv.number ?? 'پیش‌نویس'}`}
                      >
                        <TableCell className="font-medium">{inv.number ? inv.number.toLocaleString('fa-IR') : '—'}</TableCell>
                        <TableCell>{inv.customer.name}</TableCell>
                        <TableCell>
                          <Money value={inv.total} className="font-medium" />
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={inv.status} label={INVOICE_STATUS[inv.status]} />
                        </TableCell>
                        <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{formatDateFa(inv.createdAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {printInvoice ? <InvoicePrint invoice={printInvoice} orgName={me.org?.name ?? 'سازمان'} /> : null}

      {newOpen ? (
        <NewInvoiceDialog
          taxRate={taxRate}
          onClose={() => setNewOpen(false)}
          onCreated={async () => {
            setNewOpen(false)
            await load()
            await onRefreshMe()
          }}
        />
      ) : null}

      <Dialog open={detail !== null || detailLoading} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto scroll-slim sm:max-w-2xl">
          {detail ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  فاکتور {detail.number ? detail.number.toLocaleString('fa-IR') : 'پیش‌نویس'}
                  <StatusBadge status={detail.status} label={INVOICE_STATUS[detail.status]} />
                </DialogTitle>
                <DialogDescription>
                  مشتری: {detail.customer.name}
                  {detail.moadianRef ? ` · کد رهگیری مؤدیان: ${detail.moadianRef}` : ''}
                </DialogDescription>
              </DialogHeader>

              {/* اقلام فاکتور — با اسکرول سبک */}
              <div className="max-h-64 overflow-y-auto scroll-slim rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead className="text-start text-muted-foreground text-xs">شرح</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">تعداد</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">قیمت واحد</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">جمع</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.items.map((it) => (
                      <TableRow key={it.id} className="hover:bg-muted/40">
                        <TableCell>{it.description}</TableCell>
                        <TableCell>{it.quantity.toLocaleString('fa-IR')}</TableCell>
                        <TableCell>{formatToman(it.unitPrice)}</TableCell>
                        <TableCell>{formatToman(it.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* جمع‌ها — پس‌زمینه گرادیان نرم برند (در حالت تاریک بدون گرادیان) */}
              <div className="space-y-1 rounded-lg gradient-brand-soft p-4 text-sm dark:bg-none! dark:bg-primary/10">
                <div className="flex justify-between">
                  <span>جمع اقلام</span>
                  <Money value={detail.subtotal} />
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>مالیات بر ارزش افزوده ({detail.taxRate.toLocaleString('fa-IR')}٪)</span>
                  <Money value={detail.taxAmount} />
                </div>
                <Separator className="my-2" />
                <div className="flex justify-between text-base font-extrabold">
                  <span>مبلغ نهایی</span>
                  <span className="text-gradient-brand">{formatToman(detail.total)} تومان</span>
                </div>
              </div>

              {detail.payments && detail.payments.length > 0 ? (
                <div className="rounded-lg border p-3 text-sm">
                  <p className="mb-2 font-semibold">پرداخت‌های ثبت‌شده</p>
                  {detail.payments.map((p) => (
                    <p key={p.id} className="text-muted-foreground">
                      {formatDateFa(p.paidAt)} · {p.method === 'CASH' ? 'نقدی' : 'درگاه'} · {formatToman(p.amount)} تومان
                    </p>
                  ))}
                </div>
              ) : null}

              <DialogFooter className="flex flex-wrap gap-2">
                {canEdit && detail.status === 'DRAFT' ? (
                  <SubmitButton onClick={() => action(`/api/invoices/${detail.id}/issue`, 'فاکتور صادر شد')} loading={actionLoading === `/api/invoices/${detail.id}/issue`}>
                    صدور فاکتور
                  </SubmitButton>
                ) : null}
                {canEdit && detail.status === 'ISSUED' ? (
                  <SubmitButton
                    onClick={() => action(`/api/invoices/${detail.id}/moadian`, 'فاکتور به سامانه مؤدیان ارسال شد')}
                    loading={actionLoading === `/api/invoices/${detail.id}/moadian`}
                  >
                    <Send className="me-2 h-4 w-4" />
                    ارسال به مؤدیان
                  </SubmitButton>
                ) : null}
                {(canPay && (detail.status === 'ISSUED' || detail.status === 'SENT')) ? (
                  <SubmitButton
                    onClick={() => action(`/api/invoices/${detail.id}/pay`, 'پرداخت مشتری ثبت و فاکتور تسویه شد')}
                    loading={actionLoading === `/api/invoices/${detail.id}/pay`}
                  >
                    <CircleCheck className="me-2 h-4 w-4" />
                    ثبت پرداخت مشتری
                  </SubmitButton>
                ) : null}
                {/* چاپ/PDF — برای همه نقش‌ها حتی VIEWER (دلتا ۳.۰-۲) */}
                <Button variant="outline" onClick={() => setPrintInvoice(detail)}>
                  <Printer className="me-2 h-4 w-4" />
                  چاپ / PDF
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              {/* در حالت لودینگ عنوان دیالوگ باید برای خواننده صفحه موجود باشد (دسترس‌پذیری) */}
              <DialogTitle className="sr-only">در حال دریافت جزئیات فاکتور</DialogTitle>
              <Loading label="در حال دریافت جزئیات فاکتور..." />
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// دیالوگ ایجاد فاکتور — اقلام تکرارشونده + محاسبه زنده مالیات
function NewInvoiceDialog({
  taxRate,
  onClose,
  onCreated,
}: {
  taxRate: number
  onClose: () => void
  onCreated: () => Promise<void>
}) {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [customerId, setCustomerId] = useState<string>('')
  const [quickName, setQuickName] = useState('')
  const [quickPhone, setQuickPhone] = useState('')
  const [items, setItems] = useState<ItemRow[]>([{ description: '', quantity: '1', unitPrice: '' }])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api
      .get<{ customers: Customer[] }>('/api/crm/customers')
      .then((d) => setCustomers(d.customers))
      .catch(() => setCustomers([]))
  }, [])

  const totals = useMemo(() => {
    let subtotal = 0
    let valid = items.length > 0
    for (const it of items) {
      const qty = Number(it.quantity)
      const price = parseAmount(it.unitPrice)
      if (!it.description.trim() || !Number.isInteger(qty) || qty < 1 || price === null) {
        valid = false
        continue
      }
      subtotal += qty * price
    }
    return { subtotal, ...calcTax(subtotal, taxRate), valid }
  }, [items, taxRate])

  const submit = async () => {
    setSaving(true)
    try {
      let targetCustomerId = customerId
      if (!targetCustomerId && quickName.trim()) {
        const created = await api.post<{ customer: Customer }>('/api/crm/customers', { name: quickName, phone: quickPhone })
        targetCustomerId = created.customer.id
      }
      if (!targetCustomerId) {
        toast.error('انتخاب یا ثبت مشتری الزامی است')
        setSaving(false)
        return
      }
      const payload = {
        customerId: targetCustomerId,
        items: items.map((it) => ({ description: it.description, quantity: Number(it.quantity), unitPrice: parseAmount(it.unitPrice) })),
      }
      await api.post<{ invoice: Invoice }>('/api/invoices', payload)
      toast.success('پیش‌نویس فاکتور ساخته شد — برای شماره‌گیری، آن را صادر کنید')
      await onCreated()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto scroll-slim sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>فاکتور جدید</DialogTitle>
          <DialogDescription>
            نرخ مالیات بر ارزش افزوده {taxRate.toLocaleString('fa-IR')}٪ به‌صورت خودکار از پیکربندی سامانه اعمال می‌شود.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {customers.length > 0 ? (
            <div className="space-y-1.5">
              <Label>مشتری</Label>
              <Select value={customerId} onValueChange={setCustomerId}>
                <SelectTrigger aria-label="انتخاب مشتری">
                  <SelectValue placeholder="انتخاب مشتری..." />
                </SelectTrigger>
                <SelectContent>
                  {customers.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {!customerId ? (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-dashed p-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="qName">ثبت سریع مشتری جدید</Label>
                <Input id="qName" placeholder="نام مشتری" value={quickName} onChange={(e) => setQuickName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="qPhone">شماره (اختیاری)</Label>
                <Input id="qPhone" dir="ltr" inputMode="numeric" value={quickPhone} onChange={(e) => setQuickPhone(e.target.value)} />
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label>اقلام فاکتور</Label>
            {items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <Input
                  className="col-span-12 sm:col-span-6"
                  placeholder="شرح کالا یا خدمات"
                  value={item.description}
                  onChange={(e) => {
                    const next = [...items]
                    next[idx] = { ...next[idx], description: e.target.value }
                    setItems(next)
                  }}
                />
                <Input
                  className="col-span-4 sm:col-span-2"
                  dir="ltr"
                  inputMode="numeric"
                  placeholder="تعداد"
                  value={item.quantity}
                  onChange={(e) => {
                    const next = [...items]
                    next[idx] = { ...next[idx], quantity: e.target.value }
                    setItems(next)
                  }}
                />
                <Input
                  className="col-span-6 sm:col-span-3"
                  dir="ltr"
                  inputMode="numeric"
                  placeholder="قیمت واحد (تومان)"
                  value={item.unitPrice}
                  onChange={(e) => {
                    const next = [...items]
                    next[idx] = { ...next[idx], unitPrice: e.target.value }
                    setItems(next)
                  }}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="col-span-2 sm:col-span-1"
                  onClick={() => setItems(items.filter((_, i) => i !== idx))}
                  disabled={items.length === 1}
                  aria-label="حذف قلم"
                >
                  <Trash2 className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setItems([...items, { description: '', quantity: '1', unitPrice: '' }])}
            >
              <Plus className="me-2 h-4 w-4" />
              افزودن قلم
            </Button>
          </div>

          {/* جمع‌های زنده — پس‌زمینه گرادیان نرم برند (در حالت تاریک بدون گرادیان) */}
          <div className="space-y-1 rounded-lg gradient-brand-soft p-4 text-sm dark:bg-none! dark:bg-primary/10">
            <div className="flex justify-between">
              <span>جمع اقلام</span>
              <span>{formatToman(totals.subtotal)} تومان</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>مالیات ارزش افزوده ({taxRate.toLocaleString('fa-IR')}٪)</span>
              <span>{formatToman(totals.taxAmount)} تومان</span>
            </div>
            <div className="flex justify-between pt-1 text-base font-extrabold">
              <span>مبلغ نهایی</span>
              <span className="text-gradient-brand">{formatToman(totals.total)} تومان</span>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            انصراف
          </Button>
          <SubmitButton onClick={submit} loading={saving} disabled={!totals.valid}>
            ساخت پیش‌نویس فاکتور
          </SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
