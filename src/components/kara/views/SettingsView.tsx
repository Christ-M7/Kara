'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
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
import { type Me, type OrgImportResult, type SessionInfo } from '@/lib/types'
import { ArchiveRestore, Database, Download, FileUp, Loader2, LogOut, MonitorSmartphone, ShieldAlert, ShieldX, User } from 'lucide-react'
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

        {/* پشتیبان‌گیری و بازیابی — دلتا ۵.۰-۷ */}
        <BackupCard me={me} onRefreshMe={onRefreshMe} />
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

      {/* نشست‌های فعال — دلتا ۴.۰-۴ */}
      <SessionsCard />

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

// پشتیبان‌گیری/بازیابی (دلتا ۵.۰-۷) — فایل خروجی → سازمان جدید با مالکیت کاربر فعلی
function BackupCard({ me, onRefreshMe }: { me: Me; onRefreshMe: () => Promise<void> }) {
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<OrgImportResult | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const onPickFile = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      toast.error('حجم فایل پشتیبان باید کمتر از ۲ مگابایت باشد')
      return
    }
    let backup: unknown
    try {
      backup = JSON.parse(await file.text())
    } catch {
      toast.error('فایل انتخاب‌شده JSON معتبر نیست')
      return
    }
    setImporting(true)
    try {
      const res = await api.post<OrgImportResult>('/api/org/import', { backup })
      setResult(res)
      toast.success(`بازیابی کامل شد — سازمان «${res.orgName}» ساخته شد`)
      await onRefreshMe()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'بازیابی ناموفق بود')
    } finally {
      setImporting(false)
    }
  }

  return (
    <Card className="animate-fade-up">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-3">
          <GradientIcon icon={ArchiveRestore} tone="emerald" />
          <div>
            <CardTitle className="text-base">پشتیبان‌گیری و بازیابی</CardTitle>
            <CardDescription>فایل خروجی را در هر زمان به‌عنوان سازمان جدید بازگردانید — هیچ رکوردی رونویسی نمی‌شود</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void onPickFile(file)
            e.target.value = ''
          }}
        />
        <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={importing}>
          {importing ? <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden /> : <FileUp className="me-2 h-4 w-4" aria-hidden />}
          {importing ? 'در حال بازیابی...' : 'بازیابی از فایل پشتیبان'}
        </Button>
        <p className="text-xs text-muted-foreground">
          مشتری‌ها، فاکتورها (با اقلام، تخفیف و پرداخت‌ها)، هزینه‌ها و چک‌ها با تاریخ اصلی بازمی‌گردند؛
          کیف پول، تراکنش‌ها و اشتراک‌ها به‌دلیل اثر مالی واقعی بازیابی نمی‌شوند.
        </p>
        {result ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300">
            بازیابی موفق: {result.counts.customers.toLocaleString('fa-IR')} مشتری · {result.counts.invoices.toLocaleString('fa-IR')} فاکتور ·{' '}
            {result.counts.expenses.toLocaleString('fa-IR')} هزینه · {result.counts.cheques.toLocaleString('fa-IR')} چک
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

// مدیر دستگاه‌ها — فهرست نشست‌های فعال، ابطال تک‌نشست و ابطال همه به‌جز جاری
function SessionsCard() {
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await api.get<{ sessions: SessionInfo[] }>('/api/auth/sessions')
      setSessions(data.sessions)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'دریافت نشست‌ها ناموفق بود')
      setSessions([])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const revokeOne = async (id: string) => {
    setBusy(id)
    try {
      await api.del(`/api/auth/sessions/${id}`)
      toast.success('نشست ابطال شد — آن دستگاه در اولین درخواست بعدی از حساب خارج می‌شود')
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'ابطال ناموفق بود')
    } finally {
      setBusy(null)
    }
  }

  const revokeAll = async () => {
    setBusy('all')
    try {
      const data = await api.post<{ revokedCount: number }>('/api/auth/sessions/revoke-all')
      toast.success(`${data.revokedCount.toLocaleString('fa-IR')} نشست دیگر ابطال شد`)
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'ابطال ناموفق بود')
    } finally {
      setBusy(null)
    }
  }

  const others = sessions?.filter((s) => !s.current) ?? []

  return (
    <Card className="mt-4 animate-fade-up">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2.5 text-base">
          <GradientIcon icon={MonitorSmartphone} tone="brand" />
          نشست‌های فعال
        </CardTitle>
        <CardDescription>
          دستگاه‌هایی که با حساب شما وارد شده‌اند؛ هر نشست با «خروج از حساب» یا ابطال این‌جا می‌بندد.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {sessions === null ? (
          <div className="h-16 animate-pulse rounded-xl bg-muted" />
        ) : (
          <>
            <div className="max-h-56 overflow-y-auto scroll-slim space-y-2">
              {sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 rounded-xl border p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium" dir="ltr">
                      {s.userAgent?.slice(0, 60) ?? 'دستگاه ناشناس'}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      ورود: {new Date(s.createdAt).toLocaleDateString('fa-IR')}
                      {s.current ? ' · این دستگاه' : ''}
                    </p>
                  </div>
                  {s.current ? (
                    <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                      جاری
                    </span>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="shrink-0 text-rose-600 dark:text-rose-400"
                      onClick={() => void revokeOne(s.id)}
                      disabled={busy === s.id}
                      aria-label={`ابطال نشست ${s.id.slice(0, 6)}`}
                    >
                      {busy === s.id ? (
                        <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden />
                      ) : (
                        <ShieldX className="me-1.5 h-4 w-4" aria-hidden />
                      )}
                      ابطال
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {others.length > 0 ? (
              <Button variant="outline" className="mt-3" onClick={() => void revokeAll()} disabled={busy === 'all'}>
                {busy === 'all' ? <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden /> : <ShieldX className="me-2 h-4 w-4" aria-hidden />}
                ابطال همه نشست‌های دیگر
              </Button>
            ) : (
              <p className="mt-3 text-xs text-muted-foreground">نشست دیگری غیر از همین دستگاه باز نیست.</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
