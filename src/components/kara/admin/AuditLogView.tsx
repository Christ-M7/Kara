'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError, authedFetch } from '@/lib/client/api'
import { formatDateTimeFa } from '@/lib/money'
import { SYSTEM_ROLES } from '@/lib/labels'
import { type AuditLogRow } from '@/lib/types'
import { type LucideIcon, Building2, Download, FileClock, Gift, KeyRound, Landmark, LifeBuoy, Loader2, Package, ReceiptText, ScrollText, Search, Users, Wallet } from 'lucide-react'
import { EmptyState, Loading, PageHeader } from '../bits'
import { ShieldCheck, ShieldX } from 'lucide-react'

// کلاس هدر و ردیف جدول در زبان «آرورا»
const TH = 'bg-muted/50 text-muted-foreground text-xs'
const TR = 'hover:bg-muted/40 transition'

// گروه‌های پیشوند اقدام برای فیلتر دقیق (دلتا ۳.۰-۴)
const ACTION_PREFIXES = [
  { value: 'ALL', label: 'همه اقدامات' },
  { value: 'wallet.', label: 'کیف پول' },
  { value: 'invoice.', label: 'فاکتور' },
  { value: 'moadian.', label: 'مؤدیان' },
  { value: 'payment.', label: 'پرداخت درگاه' },
  { value: 'transfer.', label: 'حواله' },
  { value: 'org.', label: 'سازمان' },
  { value: 'auth.', label: 'احراز هویت' },
  { value: 'member.', label: 'اعضای تیم' },
  { value: 'plan.', label: 'پلن‌ها' },
  { value: 'subscription.', label: 'اشتراک' },
  { value: 'affiliate.', label: 'همکاری در فروش' },
  { value: 'ticket.', label: 'تیکت' },
] as const

// آیکون کوچک بر اساس پیشوند اقدام — صرفاً نمایشی
function actionIcon(action: string): LucideIcon {
  if (action.startsWith('wallet.')) return Wallet
  if (action.startsWith('invoice.') || action.startsWith('moadian.')) return ReceiptText
  if (action.startsWith('org.')) return Building2
  if (action.startsWith('user.') || action.startsWith('auth.')) return KeyRound
  if (action.startsWith('member.')) return Users
  if (action.startsWith('ticket.')) return LifeBuoy
  if (action.startsWith('payment.') || action.startsWith('transfer.')) return Landmark
  if (action.startsWith('affiliate.')) return Gift
  if (action.startsWith('plan.') || action.startsWith('subscription.') || action.startsWith('dunning.')) return Package
  return ScrollText
}

// لاگ ممیز — فقط خواندنی؛ هر اقدام ادمین و مالی اینجا ردپا دارد
// دلتا ۳.۰-۴: فیلتر گروه اقدام + خروجی CSV سازگار با اکسل فارسی
export function AuditLogView() {
  const [logs, setLogs] = useState<AuditLogRow[] | null>(null)
  const [q, setQ] = useState('')
  const [actionFilter, setActionFilter] = useState('ALL')
  const [exporting, setExporting] = useState(false)
  const [verify, setVerify] = useState<{ ok: boolean; checked: number; unguarded: number; brokenAt: string | null; brokenReason: string | null; forks: number } | null>(null)
  const [verifying, setVerifying] = useState(false)

  // راستی‌آزمایی زنجیره هش ممیز (دلتا ۳.۵-۱) — بازسازی کل تاریخچه و کشف دستکاری
  const runVerify = useCallback(async () => {
    setVerifying(true)
    try {
      const data = await api.get<{ ok: boolean; checked: number; unguarded: number; brokenAt: string | null; brokenReason: string | null; forks: number }>('/api/admin/audit/verify')
      setVerify(data)
      if (data.ok) toast.success(`زنجیره ممیز سالم است — ${data.checked.toLocaleString('fa-IR')} رکورد بررسی شد`)
      else toast.error(`شکست زنجیره: ${data.brokenReason ?? 'نامشخص'} در رکورد ${data.brokenAt?.slice(0, 8) ?? '—'}`)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'راستی‌آزمایی ناموفق بود')
    } finally {
      setVerifying(false)
    }
  }, [])

  // جستجو با debounce + گارد ترتیب؛ خطا به کاربر اعلام می‌شود نه حالت خالی گمراه‌کننده
  const seqRef = useRef(0)
  useEffect(() => {
    const seq = ++seqRef.current
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams()
        if (q) params.set('q', q)
        if (actionFilter !== 'ALL') params.set('action', actionFilter)
        const data = await api.get<{ logs: AuditLogRow[] }>(`/api/admin/audit?${params.toString()}`)
        if (seqRef.current === seq) setLogs(data.logs)
      } catch (e) {
        if (seqRef.current === seq) {
          toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
          setLogs([])
        }
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [q, actionFilter])

  // خروجی CSV — دانلود مستقیم فایل با همان فیلترهای فعال (authedFetch با فالبک Bearer و refresh خودکار)
  const exportCsv = useCallback(async () => {
    setExporting(true)
    try {
      const params = new URLSearchParams()
      if (q) params.set('q', q)
      if (actionFilter !== 'ALL') params.set('action', actionFilter)
      const res = await authedFetch(`/api/admin/audit/export?${params.toString()}`)
      if (!res.ok) {
        toast.error('خروجی CSV ناموفق بود')
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `kara-audit-${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('خروجی CSV دانلود شد')
    } catch {
      toast.error('خروجی CSV ناموفق بود')
    } finally {
      setExporting(false)
    }
  }, [q, actionFilter])

  return (
    <div>
      <div className="aurora" aria-hidden />

      <PageHeader title="لاگ ممیز" description="رکورد تغییرناپذیر همه اقدامات حساس — append-only">
        <div className="relative">
          <Search className="absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="جستجوی آزاد در اقدام…"
            className="w-52 pe-9"
            dir="ltr"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={actionFilter} onValueChange={setActionFilter}>
          <SelectTrigger className="w-40" aria-label="فیلتر گروه اقدام">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ACTION_PREFIXES.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={() => void exportCsv()} disabled={exporting} aria-label="دانلود خروجی CSV">
          {exporting ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Download className="me-2 h-4 w-4" />}
          خروجی CSV
        </Button>
        <Button variant="outline" onClick={() => void runVerify()} disabled={verifying} aria-label="راستی‌آزمایی زنجیره ممیز">
          {verifying ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : verify?.ok === true ? <ShieldCheck className="me-2 h-4 w-4 text-emerald-600 dark:text-emerald-400" /> : verify?.ok === false ? <ShieldX className="me-2 h-4 w-4 text-rose-600 dark:text-rose-400" /> : <ShieldCheck className="me-2 h-4 w-4" />}
          راستی‌آزمایی زنجیره
        </Button>
      </PageHeader>

      {/* نتیجه راستی‌آزمایی — فقط پس از اجرا نمایش داده می‌شود */}
      {verify ? (
        <Card className={`animate-fade-up border ${verify.ok ? 'border-emerald-500/30' : 'border-rose-500/40'}`}>
          <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-1.5 p-4 text-sm">
            {verify.ok ? (
              <span className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="h-4 w-4" aria-hidden />
                زنجیره ممیز دست‌نخورده است
              </span>
            ) : (
              <span className="flex items-center gap-2 font-semibold text-rose-700 dark:text-rose-400">
                <ShieldX className="h-4 w-4" aria-hidden />
                شکست زنجیره — {verify.brokenReason === 'HASH_MISMATCH' ? 'مغایرت هش (دستکاری)' : verify.brokenReason === 'CHAIN_GAP' ? 'گسست زنجیره' : 'نامشخص'}
                {verify.brokenAt ? <code className="text-xs">{verify.brokenAt.slice(0, 10)}…</code> : null}
              </span>
            )}
            <span className="text-muted-foreground">رکوردهای گارددار: {verify.checked.toLocaleString('fa-IR')}</span>
            {verify.unguarded > 0 ? <span className="text-amber-600 dark:text-amber-400">بدون هش: {verify.unguarded.toLocaleString('fa-IR')}</span> : null}
            {verify.forks > 0 ? <span className="text-rose-600 dark:text-rose-400">انشعاب: {verify.forks.toLocaleString('fa-IR')}</span> : null}
          </CardContent>
        </Card>
      ) : null}

      {logs === null ? (
        <Loading />
      ) : logs.length === 0 ? (
        <EmptyState icon={FileClock} title="رکوردی یافت نشد" description="با انجام اقدامات سامانه، لاگ ممیز پر می‌شود." />
      ) : (
        <Card className="animate-fade-up">
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={TH}>زمان</TableHead>
                    <TableHead className={TH}>عامل</TableHead>
                    <TableHead className={TH}>اقدام</TableHead>
                    <TableHead className={TH}>موجودیت</TableHead>
                    <TableHead className={TH}>سازمان</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((log) => {
                    const Icon = actionIcon(log.action)
                    return (
                      <TableRow key={log.id} className={TR}>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{formatDateTimeFa(log.createdAt)}</TableCell>
                        <TableCell>
                          {log.actor?.phone ? (
                            <span dir="ltr" className="text-sm">
                              {log.actor.phone}
                              {log.actor.systemRole !== 'NONE' ? ` · ${SYSTEM_ROLES[log.actor.systemRole]}` : ''}
                            </span>
                          ) : (
                            'سیستم'
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="flex items-center gap-1.5">
                            <Icon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                            <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs" dir="ltr">
                              {log.action}
                            </span>
                          </span>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground" dir="ltr">
                          {log.entity}
                          {log.entityId ? `#${log.entityId.slice(-6)}` : ''}
                        </TableCell>
                        <TableCell className="text-xs">{log.org?.name ?? '—'}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
