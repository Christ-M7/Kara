'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, ApiClientError, authedFetch } from '@/lib/client/api'
import { ORG_ROLES, SYSTEM_ROLES } from '@/lib/labels'
import { type Me } from '@/lib/types'
import { Database, Download, LogOut, ShieldAlert, User } from 'lucide-react'
import { GradientIcon, PageHeader, SubmitButton } from '../bits'

// تنظیمات: پروفایل، خروجی داده (حریم خصوصی)، حذف حساب، خروج
export function SettingsView({ me, onRefreshMe, onLogout }: { me: Me; onRefreshMe: () => Promise<void>; onLogout: () => Promise<void> }) {
  const [name, setName] = useState(me.user.name ?? '')
  const [saving, setSaving] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const isOwner = me.org?.role === 'OWNER'
  // سرویس خروجی داده فقط مالک/مدیر را می‌پذیرد — دکمه فقط برای همین نقش‌ها نمایش داده می‌شود
  const canExport = ['OWNER', 'ADMIN'].includes(me.org?.role ?? '')

  const saveName = async () => {
    setSaving(true)
    try {
      await api.patch('/api/profile', { name })
      toast.success('پروفایل ذخیره شد')
      await onRefreshMe()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setSaving(false)
    }
  }

  const exportData = async () => {
    setExporting(true)
    try {
      const res = await authedFetch('/api/org/export')
      if (!res.ok) throw new Error()
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'kara-org-export.json'
      a.click()
      URL.revokeObjectURL(url)
      toast.success('خروجی داده دانلود شد')
    } catch {
      toast.error('دریافت خروجی ناموفق بود')
    } finally {
      setExporting(false)
    }
  }

  const deleteAccount = async () => {
    setDeleting(true)
    try {
      await api.del('/api/profile')
      toast.success('حساب شما حذف شد')
      await onLogout()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div>
      <div className="aurora" aria-hidden />

      <PageHeader title="تنظیمات" description="پروفایل، حریم خصوصی و نشست" />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="animate-fade-up">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <GradientIcon icon={User} tone="brand" />
              <div>
                <CardTitle className="text-base">پروفایل</CardTitle>
                <CardDescription>
                  شماره: <span dir="ltr">{me.user.phone}</span> · نقش سازمانی: {ORG_ROLES[me.org?.role ?? '']}
                  {me.user.systemRole !== 'NONE' ? ` · نقش سیستمی: ${SYSTEM_ROLES[me.user.systemRole]}` : ''}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="profName">نام نمایشی</Label>
              <Input id="profName" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <SubmitButton onClick={saveName} loading={saving}>
              ذخیره پروفایل
            </SubmitButton>
          </CardContent>
        </Card>

        <Card className="animate-fade-up">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3">
              <GradientIcon icon={Database} tone="brand" />
              <div>
                <CardTitle className="text-base">حریم خصوصی و داده‌ها</CardTitle>
                <CardDescription>خروجی کامل داده‌های سازمان در قالب JSON — قابل حمل بین سرویس‌ها</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {canExport ? (
              <Button variant="outline" onClick={exportData} disabled={exporting}>
                <Download className="me-2 h-4 w-4" />
                {exporting ? 'در حال آماده‌سازی...' : 'دریافت خروجی داده سازمان'}
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">خروجی داده سازمان فقط برای مالک یا مدیر سازمان فعال است.</p>
            )}
            {!isOwner ? (
              <div>
                <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
                  <ShieldAlert className="me-2 h-4 w-4" />
                  حذف حساب کاربری
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                به‌عنوان مالک سازمان، ابتدا باید مالکیت را منتقل کنید؛ حذف حساب مالک مجاز نیست.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>حذف حساب کاربری</AlertDialogTitle>
            <AlertDialogDescription>
              حساب شما غیرفعال و تمام نشست‌ها ابطال می‌شود. این عملیات در اسکلت برگشت‌ناپذیر است. ادامه می‌دهید؟
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>انصراف</AlertDialogCancel>
            <AlertDialogAction
              className="gradient-rose text-white hover:brightness-110"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault()
                deleteAccount()
              }}
            >
              {deleting ? 'در حال حذف...' : 'حذف حساب'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Card className="mt-4 animate-fade-up">
        <CardContent className="flex items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <GradientIcon icon={LogOut} tone="rose" />
            <span className="text-sm text-muted-foreground">خروج از حساب در این دستگاه</span>
          </div>
          <Button variant="destructive" onClick={onLogout}>
            <LogOut className="me-2 h-4 w-4" />
            خروج
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
