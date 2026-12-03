'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateTimeFa, formatToman } from '@/lib/money'
import { SYSTEM_ROLES } from '@/lib/labels'
import { type AdminStats, type AuditLogRow } from '@/lib/types'
import { type LucideIcon, Building2, FileText, LifeBuoy, ReceiptText, TrendingUp, Users, Wallet } from 'lucide-react'
import { Loading, PageHeader } from '../bits'

// تُن نشان گرادیانی کارت‌های KPI — فوشیا برای فاکتور صادرشده
const TONE_CLASS: Record<'brand' | 'emerald' | 'amber' | 'rose' | 'fuchsia', string> = {
  brand: 'gradient-brand text-white',
  emerald: 'gradient-emerald text-white',
  amber: 'gradient-amber text-white',
  rose: 'gradient-rose text-white',
  fuchsia: 'bg-gradient-to-br from-fuchsia-500 to-pink-500 text-white',
}

// کلاس هدر و ردیف جدول در زبان «آرورا»
const TH = 'bg-muted/50 text-muted-foreground text-xs'
const TR = 'hover:bg-muted/40 transition'

// داشبورد ادمین: شاخص‌های کلیدی + آخرین رخدادهای ممیز
export function AdminDashboardView() {
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    api
      .get<AdminStats>('/api/admin/stats')
      .then((d) => {
        if (!cancelled) {
          setStats(d)
          setError(null)
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      })
    return () => {
      cancelled = true
    }
  }, [reloadTick])

  if (error) {
    return (
      <div>
        <div className="aurora" aria-hidden />
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-center">
          <p className="text-sm text-rose-700 dark:text-rose-400">{error}</p>
          <Button variant="outline" className="mt-3" onClick={() => setReloadTick((t) => t + 1)}>
            تلاش مجدد
          </Button>
        </div>
      </div>
    )
  }

  if (!stats) return <Loading />

  return (
    <div>
      <div className="aurora" aria-hidden />

      <PageHeader title="داشبورد سامانه" description="شاخص‌های کلیدی کسب‌وکار و سلامت سامانه" />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Building2} tone="brand" label="سازمان‌ها" value={stats.orgs.toLocaleString('fa-IR')} />
        <StatCard icon={Users} tone="amber" label="کاربران" value={stats.users.toLocaleString('fa-IR')} />
        <StatCard icon={FileText} tone="brand" label="اشتراک‌های فعال" value={stats.activeSubs.toLocaleString('fa-IR')} />
        <StatCard icon={TrendingUp} tone="emerald" label="MRR" value={`${formatToman(stats.mrr)} تومان`} />
        <StatCard
          icon={ReceiptText}
          tone="amber"
          label="حواله‌های در انتظار تایید"
          value={stats.pendingTransfers.toLocaleString('fa-IR')}
          accent={stats.pendingTransfers > 0}
        />
        <StatCard
          icon={LifeBuoy}
          tone="rose"
          label="تیکت‌های باز"
          value={stats.openTickets.toLocaleString('fa-IR')}
          accent={stats.openTickets > 0}
        />
        <StatCard icon={ReceiptText} tone="fuchsia" label="فاکتورهای صادرشده" value={stats.invoicesIssued.toLocaleString('fa-IR')} />
        <StatCard icon={Wallet} tone="emerald" label="موجودی کل کیف پول‌ها" value={`${formatToman(stats.walletTotal)} تومان`} />
      </div>

      <Card className="mt-6 animate-fade-up">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">آخرین رخدادهای لاگ ممیز</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="max-h-96 overflow-y-auto scroll-slim rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={TH}>اقدام</TableHead>
                  <TableHead className={TH}>عامل</TableHead>
                  <TableHead className={TH}>سازمان</TableHead>
                  <TableHead className={`hidden md:table-cell ${TH}`}>زمان</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stats.recentAudit.map((log: AuditLogRow) => (
                  <TableRow key={log.id} className={TR}>
                    <TableCell>
                      <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs" dir="ltr">
                        {log.action}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {log.actor?.phone
                        ? `${log.actor.phone}${log.actor.systemRole !== 'NONE' ? ` (${SYSTEM_ROLES[log.actor.systemRole]})` : ''}`
                        : 'سیستم'}
                    </TableCell>
                    <TableCell className="text-xs">{log.org ? log.org.name : '—'}</TableCell>
                    <TableCell className="hidden whitespace-nowrap text-xs text-muted-foreground md:table-cell">
                      {formatDateTimeFa(log.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// کارت KPI گرادیانی با هاور نرم — لحن نشان، معنای شاخص را تعیین می‌کند
function StatCard({
  icon: Icon,
  tone,
  label,
  value,
  accent,
}: {
  icon: LucideIcon
  tone: keyof typeof TONE_CLASS
  label: string
  value: string
  accent?: boolean
}) {
  return (
    <Card className={`card-hover ${accent ? 'border-amber-300 dark:border-amber-500/40' : ''}`}>
      <CardContent className="p-4">
        <div className="flex items-center gap-2.5">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-sm ${TONE_CLASS[tone]}`}
            aria-hidden
          >
            <Icon className="h-4.5 w-4.5" />
          </span>
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
        </div>
        <p className="mt-2.5 text-lg font-bold md:text-xl">{value}</p>
      </CardContent>
    </Card>
  )
}
