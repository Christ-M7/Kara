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
import { api, ApiClientError, authedFetch } from '@/lib/client/api'
import { calcTax, formatDateFa, formatToman, parseAmount } from '@/lib/money'
import { INVOICE_STATUS } from '@/lib/labels'
import { type CatalogItem, type Customer, type Invoice, type Me } from '@/lib/types'
import { type LucideIcon } from 'lucide-react'
import { BellRing, CircleCheck, Copy, Download, FileCheck2, FilePlus, FileText, Link2, Link2Off, Plus, Printer, Repeat, Search, Send, Trash2, UtensilsCrossed } from 'lucide-react'
import { EmptyState, GradientIcon, Loading, Money, PageHeader, StatusBadge, SubmitButton } from '../bits'
import { InvoicePrint } from '../InvoicePrint'

type ItemRow = { description: string; quantity: string; unitPrice: string; discount: string; unit: string }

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
  const [newOpenKind, setNewOpenKind] = useState<'INVOICE' | 'QUOTE'>('INVOICE')
  const [detail, setDetail] = useState<Invoice | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [printInvoice, setPrintInvoice] = useState<Invoice | null>(null)
  const [exporting, setExporting] = useState(false)
  const [lastPayLink, setLastPayLink] = useState<string | null>(null)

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

  // کپی فاکتور به پیش‌نویس جدید — پس از موفقیت، لیست تازه می‌شود
  const duplicateInvoice = async (inv: Invoice) => {
    setActionLoading(`dup-${inv.id}`)
    try {
      await api.post(`/api/invoices/${inv.id}/duplicate`)
      toast.success('پیش‌نویس کپی فاکتور ساخته شد — پس از صدور، مالیات با نرخ روز محاسبه می‌شود')
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setActionLoading(null)
    }
  }

  // تبدیل پیشفاکتور به فاکتور (دلتا ۴.۰-۱) — ساخت پیش‌نویس جدید از پیشفاکتور
  const convertQuote = async (inv: Invoice) => {
    setActionLoading(`conv-${inv.id}`)
    try {
      await api.post(`/api/invoices/${inv.id}/convert`)
      toast.success('پیشفاکتور به پیش‌نویس فاکتور تبدیل شد — برای شماره‌گیری، آن را صادر کنید')
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setActionLoading(null)
    }
  }

  // لینک پرداخت عمومی (دلتا ۴.۰-۳) — ساخت/کپی/ابطال
  const createPayLink = async (inv: Invoice) => {
    setActionLoading(`pl-${inv.id}`)
    try {
      const data = await api.post<{ token: string; reused: boolean }>(`/api/invoices/${inv.id}/pay-link`)
      const url = `${window.location.origin}/?pay=${data.token}`
      try {
        await navigator.clipboard.writeText(url)
        toast.success(data.reused ? 'لینک پرداخت فعال کپی شد' : 'لینک پرداخت ساخته و در کلیپ‌بورد کپی شد')
      } catch {
        toast.success('لینک پرداخت آماده است')
      }
      setLastPayLink(url)
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setActionLoading(null)
    }
  }

  const revokePayLink = async (inv: Invoice) => {
    setActionLoading(`plr-${inv.id}`)
    try {
      await api.del(`/api/invoices/${inv.id}/pay-link`)
      toast.success('لینک پرداخت باطل شد — لینک‌های قبلی دیگر کار نمی‌کنند')
      setLastPayLink(null)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setActionLoading(null)
    }
  }

  // خروجی CSV فاکتورها — دانلود با توکن احراز هویت (دلتا ۳.۵-۴)
  const exportCsv = async () => {
    setExporting(true)
    try {
      const res = await authedFetch('/api/invoices/export')
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string }
        throw new ApiClientError(body.message ?? 'خروجی CSV ناموفق بود', res.status, null)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'kara-invoices.csv'
      a.click()
      URL.revokeObjectURL(url)
      toast.success('خروجی CSV فاکتورها دریافت شد')
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setExporting(false)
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
          <Button onClick={() => { setNewOpenKind('QUOTE'); setNewOpen(true) }} variant="outline">
            <FilePlus className="me-2 h-4 w-4" />
            پیشفاکتور جدید
          </Button>
        ) : null}
        {canEdit ? (
          <Button onClick={() => { setNewOpenKind('INVOICE'); setNewOpen(true) }}>
            <FilePlus className="me-2 h-4 w-4" />
            فاکتور جدید
          </Button>
        ) : null}
        <Button variant="outline" onClick={() => void exportCsv()} disabled={exporting} aria-label="خروجی CSV فاکتورها">
          <Download className="me-2 h-4 w-4" />
          خروجی CSV
        </Button>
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
          initialKind={newOpenKind}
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
                  {detail.status === 'QUOTE' ? 'پیشفاکتور' : 'فاکتور'} {detail.number ? detail.number.toLocaleString('fa-IR') : detail.status === 'QUOTE' ? '—' : 'پیش‌نویس'}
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
                      <TableHead className="text-start text-muted-foreground text-xs">تخفیف</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">جمع</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.items.map((it) => (
                      <TableRow key={it.id} className="hover:bg-muted/40">
                        <TableCell>
                          {it.description}
                          {it.unit ? <span className="ms-1 text-[11px] text-muted-foreground">({it.unit})</span> : null}
                        </TableCell>
                        <TableCell>{it.quantity.toLocaleString('fa-IR')}</TableCell>
                        <TableCell>{formatToman(it.unitPrice)}</TableCell>
                        <TableCell>{it.discount ? `${it.discount.toLocaleString('fa-IR')}٪` : '—'}</TableCell>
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

              {canEdit && (detail.status === 'ISSUED' || detail.status === 'SENT') && lastPayLink ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs" dir="ltr">
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">لینک پرداخت فعال:</span>
                  <span className="ms-1 break-all select-all">{lastPayLink}</span>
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
                {canEdit && (detail.status === 'ISSUED' || detail.status === 'SENT') ? (
                  <SubmitButton
                    onClick={() => action(`/api/invoices/${detail.id}/remind`, 'یادآوری پرداخت ثبت شد')}
                    loading={actionLoading === `/api/invoices/${detail.id}/remind`}
                  >
                    <BellRing className="me-2 h-4 w-4" />
                    یادآوری پرداخت
                  </SubmitButton>
                ) : null}
                {canEdit ? (
                  <SubmitButton
                    onClick={() => duplicateInvoice(detail)}
                    loading={actionLoading === `dup-${detail.id}`}
                  >
                    <Copy className="me-2 h-4 w-4" />
                    کپی فاکتور
                  </SubmitButton>
                ) : null}
                {canEdit && detail.status === 'QUOTE' ? (
                  <SubmitButton
                    onClick={() => convertQuote(detail)}
                    loading={actionLoading === `conv-${detail.id}`}
                  >
                    <Repeat className="me-2 h-4 w-4" />
                    تبدیل به فاکتور
                  </SubmitButton>
                ) : null}
                {canEdit && (detail.status === 'ISSUED' || detail.status === 'SENT') ? (
                  <SubmitButton
                    onClick={() => createPayLink(detail)}
                    loading={actionLoading === `pl-${detail.id}`}
                  >
                    <Link2 className="me-2 h-4 w-4" />
                    لینک پرداخت
                  </SubmitButton>
                ) : null}
                {canEdit && (detail.status === 'ISSUED' || detail.status === 'SENT') && detail.hasActivePayLink ? (
                  <Button
                    variant="ghost"
                    onClick={() => revokePayLink(detail)}
                    disabled={actionLoading === `plr-${detail.id}`}
                    aria-label="ابطال لینک پرداخت"
                  >
                    <Link2Off className="me-2 h-4 w-4 text-rose-600 dark:text-rose-400" />
                    ابطال لینک
                  </Button>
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
              <DialogDescription className="sr-only">لطفاً چند لحظه صبر کنید.</DialogDescription>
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
  initialKind = 'INVOICE',
}: {
  taxRate: number
  onClose: () => void
  onCreated: () => Promise<void>
  initialKind?: 'INVOICE' | 'QUOTE'
}) {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [customerId, setCustomerId] = useState<string>('')
  const [quickName, setQuickName] = useState('')
  const [quickPhone, setQuickPhone] = useState('')
  const [items, setItems] = useState<ItemRow[]>([{ description: '', quantity: '1', unitPrice: '', discount: '0', unit: '' }])
  const [saving, setSaving] = useState(false)
  const [kind, setKind] = useState<'INVOICE' | 'QUOTE'>(initialKind)
  const [catalog, setCatalog] = useState<CatalogItem[]>([])

  useEffect(() => {
    api
      .get<{ customers: Customer[] }>('/api/crm/customers')
      .then((d) => setCustomers(d.customers))
      .catch(() => setCustomers([]))
    // کاتالوگ خدمات — دلتا ۴.۰-۲
    api
      .get<{ items: CatalogItem[] }>('/api/catalog')
      .then((d) => setCatalog(d.items))
      .catch(() => setCatalog([]))
  }, [])

  const totals = useMemo(() => {
    let subtotal = 0
    let discount = 0
    let valid = items.length > 0
    for (const it of items) {
      const qty = Number(it.quantity)
      const price = parseAmount(it.unitPrice)
      const discRaw = it.discount.trim() === '' ? 0 : Number(it.discount)
      const disc = Number.isInteger(discRaw) && discRaw >= 0 && discRaw <= 100 ? discRaw : -1
      if (!it.description.trim() || !Number.isInteger(qty) || qty < 1 || price === null || disc < 0) {
        valid = false
        continue
      }
      // قرارداد سراسری: round(qty × price × (1 − d/100)) — هم‌خوان با سرور
      const gross = qty * price
      const net = Math.round(gross * (1 - disc / 100))
      subtotal += net
      discount += gross - net
    }
    return { subtotal, discount, ...calcTax(subtotal, taxRate), valid }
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
        items: items
          .filter((it) => it.description.trim())
          .map((it) => ({
            description: it.description,
            quantity: Number(it.quantity),
            unitPrice: parseAmount(it.unitPrice),
            // دلتا ۵.۰-۲: تخفیف درصدی و واحد — رشته خالی یعنی بدون تخفیف
            discount: it.discount.trim() === '' ? 0 : Number(it.discount),
            ...(it.unit.trim() ? { unit: it.unit.trim() } : {}),
          })),
        ...(kind === 'QUOTE' ? { kind: 'QUOTE' as const } : {}),
      }
      await api.post<{ invoice: Invoice }>('/api/invoices', payload)
      toast.success(kind === 'QUOTE' ? 'پیشفاکتور ساخته شد — پس از پذیرش مشتری، آن را به فاکتور تبدیل کنید' : 'پیش‌نویس فاکتور ساخته شد — برای شماره‌گیری، آن را صادر کنید')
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
          <DialogTitle>{kind === 'QUOTE' ? 'پیشفاکتور جدید' : 'فاکتور جدید'}</DialogTitle>
          <DialogDescription>
            {kind === 'QUOTE'
              ? 'پیشفاکتور از سقف فاکتور ماه مستثناست و شماره نمی‌گیرد؛ پس از پذیرش مشتری، آن را به فاکتور تبدیل کنید.'
              : 'نرخ مالیات بر ارزش افزوده ' + taxRate.toLocaleString('fa-IR') + '٪ به‌صورت خودکار از پیکربندی سامانه اعمال می‌شود.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* انتخاب نوع سند — فاکتور یا پیشفاکتور (دلتا ۴.۰-۱) */}
          <div className="flex gap-2 rounded-xl border p-1.5" role="tablist" aria-label="نوع سند">
            {([
              { key: 'INVOICE', label: 'فاکتور' },
              { key: 'QUOTE', label: 'پیشفاکتور' },
            ] as const).map((opt) => (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={kind === opt.key}
                onClick={() => setKind(opt.key)}
                className={`flex-1 rounded-lg px-3 py-2 text-sm font-bold transition-colors ${
                  kind === opt.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* انتخاب از کاتالوگ خدمات (دلتا ۴.۰-۲) */}
          {catalog.length > 0 ? (
            <div className="space-y-1.5">
              <Label htmlFor="catalogPick">افزودن از کاتالوگ خدمات</Label>
              <Select
                value=""
                onValueChange={(val) => {
                  const item = catalog.find((c) => c.id === val)
                  if (!item) return
                  const emptyIdx = items.findIndex((it) => !it.description.trim() && !it.unitPrice)
                  const row: ItemRow = { description: item.title, quantity: '1', unitPrice: String(item.unitPrice), discount: '0', unit: '' }
                  if (emptyIdx >= 0) {
                    const next = [...items]
                    next[emptyIdx] = row
                    setItems(next)
                  } else {
                    setItems([...items, row])
                  }
                  toast.success(`«${item.title}» به اقلام اضافه شد`)
                }}
              >
                <SelectTrigger id="catalogPick" aria-label="انتخاب از کاتالوگ">
                  <SelectValue placeholder="یک قلم از کاتالوگ انتخاب کنید..." />
                </SelectTrigger>
                <SelectContent>
                  {catalog.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.title} — {formatToman(c.unitPrice)} تومان
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                اقلام ذخیره‌شده سازمان برای پرکردن سریع فاکتور؛ بعد از افزودن، تعداد و قیمت قابل ویرایش است.
              </p>
            </div>
          ) : null}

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
                  className="col-span-12 sm:col-span-5"
                  placeholder="شرح کالا یا خدمات"
                  value={item.description}
                  onChange={(e) => {
                    const next = [...items]
                    next[idx] = { ...next[idx], description: e.target.value }
                    setItems(next)
                  }}
                />
                <Input
                  className="col-span-4 sm:col-span-1"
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
                  className="col-span-6 sm:col-span-2"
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
                {/* دلتا ۵.۰-۲: تخفیف درصدی + واحد شمارش */}
                <Input
                  className="col-span-4 sm:col-span-2"
                  dir="ltr"
                  inputMode="numeric"
                  placeholder="٪ تخفیف"
                  value={item.discount}
                  onChange={(e) => {
                    const next = [...items]
                    next[idx] = { ...next[idx], discount: e.target.value }
                    setItems(next)
                  }}
                />
                <Input
                  className="col-span-8 sm:col-span-1"
                  placeholder="واحد"
                  value={item.unit}
                  onChange={(e) => {
                    const next = [...items]
                    next[idx] = { ...next[idx], unit: e.target.value }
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
              onClick={() => setItems([...items, { description: '', quantity: '1', unitPrice: '', discount: '0', unit: '' }]}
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
            {totals.discount > 0 ? (
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span>جمع تخفیف‌ها</span>
                <span>− {formatToman(totals.discount)} تومان</span>
              </div>
            ) : null}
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
