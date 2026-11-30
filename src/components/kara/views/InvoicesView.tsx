'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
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
import { FileText, Plus, Send, Trash2, CircleCheck } from 'lucide-react'
import { EmptyState, Loading, Money, PageHeader, StatusBadge, SubmitButton } from '../bits'

type ItemRow = { description: string; quantity: string; unitPrice: string }

const EDIT_INVOICE_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']
const PAY_INVOICE_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT']

// جریان کامل فاکتور: ایجاد پیش‌نویس → صدور → ارسال به مؤدیان → ثبت پرداخت مشتری
export function InvoicesView({ me, onRefreshMe }: { me: Me; onRefreshMe: () => Promise<void> }) {
  const [invoices, setInvoices] = useState<Invoice[] | null>(null)
  const [statusFilter, setStatusFilter] = useState<string>('ALL')
  const [newOpen, setNewOpen] = useState(false)
  const [detail, setDetail] = useState<Invoice | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [actionLoading, setActionLoading] = useState<string | null>(null)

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
      <PageHeader title="فاکتورها" description="ایجاد، صدور و ارسال فاکتور با نرخ مالیات قابل‌تنظیم">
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
            <Plus className="me-2 h-4 w-4" />
            فاکتور جدید
          </Button>
        ) : null}
      </PageHeader>

      {invoices === null ? (
        <Loading />
      ) : invoices.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={statusFilter === 'ALL' ? 'هنوز فاکتوری ثبت نشده است' : 'فاکتوری با این وضعیت یافت نشد'}
          description="اولین فاکتور را بسازید: مشتری را انتخاب کنید، اقلام را وارد کنید و مالیات به‌صورت خودکار محاسبه می‌شود."
          action={
            canEdit ? (
              <Button onClick={() => setNewOpen(true)}>
                <Plus className="me-2 h-4 w-4" />
                ساخت اولین فاکتور
              </Button>
            ) : null
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>شماره</TableHead>
                    <TableHead>مشتری</TableHead>
                    <TableHead>مبلغ کل</TableHead>
                    <TableHead>وضعیت</TableHead>
                    <TableHead className="hidden md:table-cell">تاریخ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.map((inv) => (
                    <TableRow
                      key={inv.id}
                      className="cursor-pointer"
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
                      <TableCell className="hidden md:table-cell">{formatDateFa(inv.createdAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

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

              <div className="max-h-64 overflow-y-auto scroll-slim rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>شرح</TableHead>
                      <TableHead>تعداد</TableHead>
                      <TableHead>قیمت واحد</TableHead>
                      <TableHead>جمع</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.items.map((it) => (
                      <TableRow key={it.id}>
                        <TableCell>{it.description}</TableCell>
                        <TableCell>{it.quantity.toLocaleString('fa-IR')}</TableCell>
                        <TableCell>{formatToman(it.unitPrice)}</TableCell>
                        <TableCell>{formatToman(it.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-1 rounded-lg bg-muted/60 p-4 text-sm">
                <div className="flex justify-between">
                  <span>جمع اقلام</span>
                  <Money value={detail.subtotal} />
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>مالیات بر ارزش افزوده ({detail.taxRate.toLocaleString('fa-IR')}٪)</span>
                  <Money value={detail.taxAmount} />
                </div>
                <Separator className="my-2" />
                <div className="flex justify-between font-bold">
                  <span>مبلغ نهایی</span>
                  <Money value={detail.total} />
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
                  <Trash2 className="h-4 w-4 text-red-600" />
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

          <div className="space-y-1 rounded-lg bg-muted/60 p-4 text-sm">
            <div className="flex justify-between">
              <span>جمع اقلام</span>
              <span>{formatToman(totals.subtotal)} تومان</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>مالیات ارزش افزوده ({taxRate.toLocaleString('fa-IR')}٪)</span>
              <span>{formatToman(totals.taxAmount)} تومان</span>
            </div>
            <div className="flex justify-between pt-1 font-bold">
              <span>مبلغ نهایی</span>
              <span>{formatToman(totals.total)} تومان</span>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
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
