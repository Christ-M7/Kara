'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { api, ApiClientError } from '@/lib/client/api'
import { type Customer, type CustomerStatement } from '@/lib/types'
import { formatToman, formatDateFa } from '@/lib/money'
import { FileText, Pencil, Printer, Search, Trash2, UserPlus, Users } from 'lucide-react'
import { EmptyState, GradientIcon, Loading, Money, PageHeader, StatusBadge, SubmitButton } from '../bits'
import { INVOICE_STATUS } from '@/lib/labels'

// CRM پایه — جستجو، ثبت، ویرایش، حذف نرم
// دلتا ۳.۰-۱: پشتیبانی باز شدن مستقیم رکورد از جستجوی سراسری پالت فرمان
export function CustomersView({
  focusCustomerId = null,
  onFocusConsumed,
}: {
  focusCustomerId?: string | null
  onFocusConsumed?: () => void
}) {
  const [customers, setCustomers] = useState<Customer[] | null>(null)
  const [q, setQ] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Customer | null>(null)
  const [deleting, setDeleting] = useState<Customer | null>(null)
  const [form, setForm] = useState({ name: '', phone: '', email: '', note: '' })
  const [saving, setSaving] = useState(false)
  // خلاصه حساب مشتری — دلتا ۴.۰-۶
  const [statement, setStatement] = useState<CustomerStatement | null>(null)
  const [statementLoading, setStatementLoading] = useState(false)

  const openStatement = async (c: Customer) => {
    setStatementLoading(true)
    setStatement(null)
    try {
      const data = await api.get<CustomerStatement>(`/api/crm/customers/${c.id}/statement`)
      setStatement(data)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'دریافت خلاصه حساب ناموفق بود')
    } finally {
      setStatementLoading(false)
    }
  }

  const load = useCallback(async (query: string) => {
    try {
      const data = await api.get<{ customers: Customer[] }>(`/api/crm/customers?q=${encodeURIComponent(query)}`)
      setCustomers(data.customers)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      setCustomers([])
    }
  }, [])

  // جستجو با debounce + شمارنده ترتیب: پاسخ کهنه هرگز جایگزین پاسخ تازه نمی‌شود
  const seqRef = useRef(0)
  useEffect(() => {
    const seq = ++seqRef.current
    const timer = setTimeout(async () => {
      try {
        const data = await api.get<{ customers: Customer[] }>(`/api/crm/customers?q=${encodeURIComponent(q)}`)
        if (seqRef.current === seq) setCustomers(data.customers)
      } catch (e) {
        if (seqRef.current === seq) {
          toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
          setCustomers([])
        }
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [q])

  const openNew = () => {
    setEditing(null)
    setForm({ name: '', phone: '', email: '', note: '' })
    setDialogOpen(true)
  }

  const openEdit = (c: Customer) => {
    setEditing(c)
    setForm({ name: c.name, phone: c.phone ?? '', email: c.email ?? '', note: c.note ?? '' })
    setDialogOpen(true)
  }

  // مصرف فوکوس جستجوی سراسری — باز شدن مستقیم پنل ویرایش مشتری هدف
  // (مسیر [id] برای GET وجود ندارد؛ مشتری از فهرست کامل پیدا می‌شود)
  useEffect(() => {
    if (!focusCustomerId) return
    let cancelled = false
    ;(async () => {
      try {
        const data = await api.get<{ customers: Customer[] }>('/api/crm/customers')
        const target = data.customers.find((c) => c.id === focusCustomerId)
        if (!cancelled && target) openEdit(target)
      } catch {
        /* رکورد شاید حذف شده باشد — بی‌صدا می‌گذریم */
      } finally {
        if (!cancelled) onFocusConsumed?.()
      }
    })()
    return () => {
      cancelled = true
    }
     
  }, [focusCustomerId])

  const save = async () => {
    setSaving(true)
    try {
      if (editing) {
        await api.patch(`/api/crm/customers/${editing.id}`, form)
        toast.success('مشتری ویرایش شد')
      } else {
        await api.post('/api/crm/customers', form)
        toast.success('مشتری ثبت شد')
      }
      setDialogOpen(false)
      await load(q)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!deleting) return
    try {
      await api.del(`/api/crm/customers/${deleting.id}`)
      toast.success('مشتری حذف شد')
      setDeleting(null)
      await load(q)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    }
  }

  return (
    <div>
      {/* صحنه آرورا — هاله پس‌زمینه مختص این نما */}
      <div className="aurora" aria-hidden />

      <PageHeader title="مشتریان" description="پایه CRM — جستجو، ثبت و مدیریت مشتریان سازمان">
        <div className="relative">
          <Search className="absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="جستجوی نام یا شماره..."
            className="w-56 pe-9 glass"
            aria-label="جستجوی مشتری"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Button onClick={openNew}>
          <UserPlus className="me-2 h-4 w-4" />
          مشتری جدید
        </Button>
      </PageHeader>

      {customers === null ? (
        <Loading />
      ) : customers.length === 0 ? (
        <EmptyState
          icon={Users}
          title={q ? 'مشتری‌ای با این مشخصات یافت نشد' : 'هنوز مشتری‌ای ثبت نشده است'}
          description="اولین مشتری را ثبت کنید تا بتوانید برای او فاکتور صادر کنید. این گام اولِ چک‌لیست فعال‌سازی است."
          action={
            <Button onClick={openNew}>
              <UserPlus className="me-2 h-4 w-4" />
              ثبت اولین مشتری
            </Button>
          }
        />
      ) : (
        <>
          {/* کارت شمارنده بالای لیست */}
          <div className="mb-4 flex items-center gap-3 rounded-xl border bg-card p-4 animate-fade-up">
            <GradientIcon icon={Users} tone="amber" />
            <div className="min-w-0">
              <p className="text-sm font-bold">{customers.length.toLocaleString('fa-IR')} مشتری فعال</p>
              <p className="text-xs text-muted-foreground">
                {q ? 'نتیجه جستجوی فعلی — برای مشاهده همه، عبارت جستجو را پاک کنید' : 'مجموع مشتریان ثبت‌شده سازمان'}
              </p>
            </div>
          </div>

          <Card className="animate-fade-up">
            <CardContent className="p-0">
              <div className="max-h-96 overflow-y-auto scroll-slim">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead className="text-start text-muted-foreground text-xs">نام</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">شماره</TableHead>
                      <TableHead className="hidden text-start text-muted-foreground text-xs md:table-cell">ایمیل</TableHead>
                      <TableHead className="hidden text-start text-muted-foreground text-xs md:table-cell">تاریخ ثبت</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">عملیات</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {customers.map((c) => (
                      <TableRow key={c.id} className="hover:bg-muted/40">
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            {/* آواتار حرف اول نام — با گرادیان برند */}
                            <Avatar className="h-8 w-8">
                              <AvatarFallback className="gradient-brand text-xs font-bold text-white">
                                {c.name.trim().charAt(0) || '؟'}
                              </AvatarFallback>
                            </Avatar>
                            <span className="font-medium">{c.name}</span>
                          </div>
                        </TableCell>
                        <TableCell dir="ltr">{c.phone ?? '—'}</TableCell>
                        <TableCell className="hidden md:table-cell" dir="ltr">{c.email ?? '—'}</TableCell>
                        <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{formatDateFa(c.createdAt)}</TableCell>
                        <TableCell>
                          <div className="flex gap-1">
                            <Button variant="ghost" size="icon" onClick={() => void openStatement(c)} aria-label={`خلاصه حساب ${c.name}`}>
                              <FileText className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => openEdit(c)} aria-label={`ویرایش ${c.name}`}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => setDeleting(c)} aria-label={`حذف ${c.name}`}>
                              <Trash2 className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'ویرایش مشتری' : 'ثبت مشتری جدید'}</DialogTitle>
            <DialogDescription>نام مشتری الزامی است؛ بقیه فیلدها اختیاری‌اند.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="cName">نام</Label>
              <Input id="cName" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cPhone">شماره تماس</Label>
              <Input id="cPhone" dir="ltr" inputMode="numeric" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cEmail">ایمیل</Label>
              <Input id="cEmail" dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cNote">یادداشت</Label>
              <Textarea id="cNote" rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              انصراف
            </Button>
            <SubmitButton onClick={save} loading={saving} disabled={!form.name.trim()}>
              {editing ? 'ذخیره تغییرات' : 'ثبت مشتری'}
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>حذف مشتری</AlertDialogTitle>
            <AlertDialogDescription>
              «{deleting?.name}» حذف می‌شود. فاکتورهای قبلی او باقی می‌مانند. ادامه می‌دهید؟
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>انصراف</AlertDialogCancel>
            <AlertDialogAction className="gradient-rose text-white hover:brightness-110" onClick={remove}>
              حذف مشتری
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* خلاصه حساب مشتری — دلتا ۴.۰-۶ */}
      <Dialog open={statement !== null || statementLoading} onOpenChange={(open) => !open && setStatement(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto scroll-slim sm:max-w-2xl">
          {statementLoading || !statement ? (
            <>
              <DialogTitle className="sr-only">در حال دریافت خلاصه حساب</DialogTitle>
              <DialogDescription className="sr-only">لطفاً چند لحظه صبر کنید.</DialogDescription>
              <Loading label="در حال دریافت خلاصه حساب..." />
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>خلاصه حساب — {statement.customer.name}</DialogTitle>
                <DialogDescription>
                  {statement.customer.phone ? `تلفن: ${statement.customer.phone} · ` : ''}
                  {statement.summary.invoicesCount.toLocaleString('fa-IR')} فاکتور · {statement.summary.paymentsCount.toLocaleString('fa-IR')} پرداخت
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border p-3">
                  <p className="text-[11px] text-muted-foreground">مانده باز</p>
                  <p className="mt-1 text-sm font-extrabold text-rose-600 dark:text-rose-400">{formatToman(statement.summary.openBalance)}</p>
                </div>
                <div className="rounded-xl border p-3">
                  <p className="text-[11px] text-muted-foreground">پرداخت‌شده</p>
                  <p className="mt-1 text-sm font-extrabold text-emerald-600 dark:text-emerald-400">{formatToman(statement.summary.paidTotal)}</p>
                </div>
                <div className="rounded-xl border p-3">
                  <p className="text-[11px] text-muted-foreground">جمع فاکتورها</p>
                  <p className="mt-1 text-sm font-extrabold">{formatToman(statement.summary.invoicedTotal)}</p>
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto scroll-slim rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead className="text-start text-muted-foreground text-xs">فاکتور</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">وضعیت</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">مبلغ کل</TableHead>
                      <TableHead className="hidden text-start text-muted-foreground text-xs md:table-cell">تاریخ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {statement.invoices.map((inv) => (
                      <TableRow key={inv.id} className="hover:bg-muted/40">
                        <TableCell className="font-medium">{inv.number ? inv.number.toLocaleString('fa-IR') : '—'}</TableCell>
                        <TableCell>
                          <StatusBadge status={inv.status} label={INVOICE_STATUS[inv.status] ?? inv.status} />
                        </TableCell>
                        <TableCell>
                          <Money value={inv.total} />
                        </TableCell>
                        <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                          {formatDateFa(inv.issueDate ?? inv.createdAt)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => window.print()}>
                  <Printer className="me-2 h-4 w-4" />
                  چاپ
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
