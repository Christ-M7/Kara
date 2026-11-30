'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { api, ApiClientError } from '@/lib/client/api'
import { type Customer } from '@/lib/types'
import { formatDateFa } from '@/lib/money'
import { Pencil, Plus, Search, Trash2, Users } from 'lucide-react'
import { EmptyState, Loading, PageHeader, SubmitButton } from '../bits'

// CRM پایه — جستجو، ثبت، ویرایش، حذف نرم
export function CustomersView() {
  const [customers, setCustomers] = useState<Customer[] | null>(null)
  const [q, setQ] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Customer | null>(null)
  const [deleting, setDeleting] = useState<Customer | null>(null)
  const [form, setForm] = useState({ name: '', phone: '', email: '', note: '' })
  const [saving, setSaving] = useState(false)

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
      <PageHeader title="مشتریان" description="پایه CRM — جستجو، ثبت و مدیریت مشتریان سازمان">
        <div className="relative">
          <Search className="absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="جستجوی نام یا شماره..."
            className="w-56 pe-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Button onClick={openNew}>
          <Plus className="me-2 h-4 w-4" />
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
              <Plus className="me-2 h-4 w-4" />
              ثبت مشتری
            </Button>
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>نام</TableHead>
                    <TableHead>شماره</TableHead>
                    <TableHead className="hidden md:table-cell">ایمیل</TableHead>
                    <TableHead className="hidden md:table-cell">تاریخ ثبت</TableHead>
                    <TableHead className="text-start">عملیات</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customers.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell dir="ltr">{c.phone ?? '—'}</TableCell>
                      <TableCell className="hidden md:table-cell" dir="ltr">{c.email ?? '—'}</TableCell>
                      <TableCell className="hidden md:table-cell">{formatDateFa(c.createdAt)}</TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button variant="ghost" size="icon" onClick={() => openEdit(c)} aria-label={`ویرایش ${c.name}`}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => setDeleting(c)} aria-label={`حذف ${c.name}`}>
                            <Trash2 className="h-4 w-4 text-red-600" />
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
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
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
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={remove}>
              حذف مشتری
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
