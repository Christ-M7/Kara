'use client'

import { useEffect, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman } from '@/lib/money'
import { type DashboardData, type Me } from '@/lib/types'
import { ORG_ROLES, SUB_STATUS } from '@/lib/labels'
import { CheckCircle2, Circle, FileText, Users, Wallet } from 'lucide-react'
import { Loading, StatusBadge } from '../bits'

// داشبورد سازمان: آمار سریع + چک‌لیست فعال‌سازی (هدف: اولین فاکتور در کمتر از ۵ دقیقه)
export function DashboardView({ me, onNavigate }: { me: Me; onNavigate: (key: string) => void }) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api.get<DashboardData>('/api/dashboard')
      .then((d) => {
        if (!cancelled) setData(d)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const org = me.org!
  const sub = org.subscription
  const quota = sub?.features.maxInvoicesPerMonth ?? null

  const checklist: { done: boolean; label: string; hint: string; view: string }[] = [
    { done: (data?.customersCount ?? 0) > 0, label: 'ثبت اولین مشتری', hint: 'مشتریان را در CRM ثبت کنید', view: 'customers' },
    { done: (data?.invoicesThisMonth ?? 0) > 0 || (data?.invoicesTotal ?? 0) > 0, label: 'صدور اولین فاکتور', hint: 'فاکتور پیش‌نویس بسازید و صادر کنید', view: 'invoices' },
    { done: (data?.moadianSent ?? 0) > 0, label: 'ارسال فاکتور به سامانه مؤدیان', hint: 'از پنل پایه یا حرفه‌ای', view: 'invoices' },
    { done: data?.hasTopupEver ?? false, label: 'شارژ کیف پول', hint: 'برای تمدید خودکار اشتراک', view: 'wallet' },
    { done: (data?.membersCount ?? 0) > 1, label: 'دعوت همکار', hint: 'عضو دوم تیم را اضافه کنید', view: 'team' },
  ]
  const doneCount = checklist.filter((c) => c.done).length

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold md:text-2xl">سلام، {me.user.name ?? me.user.phone}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          خلاصه وضعیت «{org.name}» — نقش شما: {ORG_ROLES[org.role] ?? org.role}
        </p>
      </div>

      {error ? (
        <Card className="border-red-200">
          <CardContent className="p-4 text-sm text-red-700">{error}</CardContent>
        </Card>
      ) : null}

      {/* آمار سریع */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Wallet} label="موجودی کیف پول" value={formatToman(data?.walletBalance ?? org.walletBalance)} suffix="تومان" onClick={() => onNavigate('wallet')} />
        <StatCard icon={FileText} label="فاکتور این ماه" value={quota === null ? `${(data?.invoicesThisMonth ?? 0).toLocaleString('fa-IR')} (نامحدود)` : `${(data?.invoicesThisMonth ?? 0).toLocaleString('fa-IR')} از ${quota.toLocaleString('fa-IR')}`} onClick={() => onNavigate('invoices')} />
        <StatCard icon={Users} label="مشتریان" value={String(data?.customersCount ?? 0)} onClick={() => onNavigate('customers')} />
        <Card className="cursor-pointer transition-shadow hover:shadow-md" onClick={() => onNavigate('subscription')}>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center justify-between text-sm font-medium text-muted-foreground">
              وضعیت اشتراک
              <StatusBadge status={sub?.status ?? 'SUSPENDED'} label={SUB_STATUS[sub?.status ?? 'SUSPENDED']} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-bold">{sub?.planName ?? '—'}</p>
            {sub ? <p className="mt-1 text-xs text-muted-foreground">تمدید: {new Date(sub.periodEnd).toLocaleDateString('fa-IR')}</p> : null}
          </CardContent>
        </Card>
      </div>

      {/* چک‌لیست فعال‌سازی */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">چک‌لیست فعال‌سازی ({doneCount} از {checklist.length})</CardTitle>
          <Progress value={(doneCount / checklist.length) * 100} className="mt-2" />
        </CardHeader>
        <CardContent className="space-y-1">
          {checklist.map((item) => (
            <button
              key={item.label}
              onClick={() => onNavigate(item.view)}
              className="flex w-full items-center gap-3 rounded-lg p-2.5 text-start transition-colors hover:bg-muted"
            >
              {item.done ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              ) : (
                <Circle className="h-5 w-5 shrink-0 text-muted-foreground" />
              )}
              <span className="flex-1">
                <span className={`block text-sm font-medium ${item.done ? 'text-muted-foreground line-through' : ''}`}>{item.label}</span>
                <span className="block text-xs text-muted-foreground">{item.hint}</span>
              </span>
            </button>
          ))}
          <Separator className="my-2" />
          <p className="text-xs text-muted-foreground px-2">
            سقف پلن فعلی: {quota === null ? 'فاکتور نامحدود' : `${quota.toLocaleString('fa-IR')} فاکتور در ماه`} — ارتقا از بخش «اشتراک»
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

function StatCard({
  icon: Icon,
  label,
  value,
  suffix,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: string
  suffix?: string
  onClick?: () => void
}) {
  return (
    <Card className="cursor-pointer transition-shadow hover:shadow-md" onClick={onClick}>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Icon className="h-4 w-4" />
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-xl font-bold">
          {value} {suffix ? <span className="text-sm font-normal text-muted-foreground">{suffix}</span> : null}
        </p>
      </CardContent>
    </Card>
  )
}
