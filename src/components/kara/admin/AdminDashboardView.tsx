'use client'

import { useEffect, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateTimeFa, formatToman } from '@/lib/money'
import { SYSTEM_ROLES } from '@/lib/labels'
import { type AdminStats } from '@/lib/types'
import {
  Building2,
  FileText,
  LifeBuoy,
  ReceiptText,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import { Loading, PageHeader } from '../bits'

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
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-sm text-red-700">{error}</p>
        <button
          className="mt-3 rounded-md border bg-background px-4 py-2 text-sm hover:bg-muted"
          onClick={() => setReloadTick((t) => t + 1)}
        >
          تلاش مجدد
        </button>
      </div>
    )
  }

  if (!stats) return <Loading />

  return (
    <div>
      <PageHeader title="داشبورد سامانه" description="شاخص‌های کلیدی کسب‌وکار و سلامت سامانه" />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Building2} label="سازمان‌ها" value={stats.orgs.toLocaleString('fa-IR')} />
        <StatCard icon={Users} label="کاربران" value={stats.users.toLocaleString('fa-IR')} />
        <StatCard icon={FileText} label="اشتراک‌های فعال" value={stats.activeSubs.toLocaleString('fa-IR')} />
        <StatCard icon={TrendingUp} label="MRR" value={`${formatToman(stats.mrr)} تومان`} />
        <StatCard icon={ReceiptText} label="حواله‌های در انتظار تایید" value={stats.pendingTransfers.toLocaleString('fa-IR')} accent={stats.pendingTransfers > 0} />
        <StatCard icon={LifeBuoy} label="تیکت‌های باز" value={stats.openTickets.toLocaleString('fa-IR')} accent={stats.openTickets > 0} />
        <StatCard icon={FileText} label="فاکتورهای صادرشده" value={stats.invoicesIssued.toLocaleString('fa-IR')} />
        <StatCard icon={Wallet} label="موجودی کل کیف پول‌ها" value={`${formatToman(stats.walletTotal)} تومان`} />
      </div>

      <Card className="mt-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">آخرین رخدادهای لاگ ممیز</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="max-h-96 space-y-2 overflow-y-auto scroll-slim">
            {stats.recentAudit.map((log) => (
              <div key={log.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm">
                <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs" dir="ltr">
                  {log.action}
                </span>
                <span className="text-muted-foreground">
                  {log.actor?.phone ? `${log.actor.phone}${log.actor.systemRole !== 'NONE' ? ` (${SYSTEM_ROLES[log.actor.systemRole]})` : ''}` : 'سیستم'}
                  {log.org ? ` · ${log.org.name}` : ''}
                </span>
                <span className="ms-auto text-xs text-muted-foreground">{formatDateTimeFa(log.createdAt)}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function StatCard({ icon: Icon, label, value, accent }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; accent?: boolean }) {
  return (
    <Card className={accent ? 'border-amber-300' : ''}>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Icon className="h-4 w-4" />
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-lg font-bold md:text-xl">{value}</p>
      </CardContent>
    </Card>
  )
}
