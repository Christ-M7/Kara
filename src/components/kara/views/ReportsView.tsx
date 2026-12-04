'use client'

// گزارش‌های تحلیلی سازمان (دلتا ۴.۰-۵) — ۱۲ ماه روند صادرشده/پرداخت‌شده +
// ۵ مشتری برتر + میانگین وصول و نرخ وصول + معوق فعلی.

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman } from '@/lib/money'
import { type AnalyticsResponse } from '@/lib/types'
import { type LucideIcon } from 'lucide-react'
import { BarChart3, Clock3, Crown, Percent, TrendingUp } from 'lucide-react'
import { EmptyState, GradientIcon, Loading, Money, PageHeader } from '../bits'

const faNum = (v: number) => v.toLocaleString('fa-IR')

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

export function ReportsView() {
  const [data, setData] = useState<AnalyticsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    api
      .get<AnalyticsResponse>('/api/reports/analytics')
      .then((d) => {
        if (!cancelled) setData(d)
      })
      .catch((e) => {
        if (!cancelled) {
          const msg = e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور'
          setError(msg)
          toast.error(msg)
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  const months = data?.months ?? []
  // حداکثر مقدار برای مقیاس نوارها
  const maxMonth = Math.max(1, ...months.map((m) => Math.max(m.issuedTotal, m.paidTotal)))

  return (
    <div>
      <div className="aurora" aria-hidden />
      <PageHeader title="گزارش‌ها" description="روند ۱۲ ماهه فروش و وصول، مشتریان برتر و شاخص‌های کلیدی وصول مطالبات" />

      {error ? (
        <Card className="border-rose-200 dark:border-rose-500/30">
          <CardContent className="p-4 text-sm text-rose-700 dark:text-rose-400">{error}</CardContent>
        </Card>
      ) : data === null ? (
        <Loading label="در حال محاسبه گزارش‌ها..." />
      ) : (
        <>
          {/* شاخص‌های کلیدی */}
          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MiniKpi icon={TrendingUp} tone="brand" label="جمع صادرشده ۱۲ ماه" delay="0ms">
              <span className="font-extrabold">
                <Money value={data.issuedTotalSum} />
              </span>
              <span className="ms-1 text-xs font-normal text-muted-foreground">تومان</span>
            </MiniKpi>
            <MiniKpi icon={TrendingUp} tone="emerald" label="جمع پرداخت‌شده ۱۲ ماه" delay="80ms">
              <span className="font-extrabold">
                <Money value={data.paidTotalSum} />
              </span>
              <span className="ms-1 text-xs font-normal text-muted-foreground">تومان</span>
            </MiniKpi>
            <MiniKpi icon={Percent} tone="amber" label="نرخ وصول" delay="160ms">
              <span className="font-extrabold">
                {data.collectionRatePct !== null ? `${faNum(data.collectionRatePct)}٪` : '—'}
              </span>
            </MiniKpi>
            <MiniKpi icon={Clock3} tone="brand" label="میانگین روز وصول" delay="240ms">
              <span className="font-extrabold">
                {data.avgDaysToPay !== null ? faNum(data.avgDaysToPay) : '—'}
              </span>
              <span className="ms-1 text-xs font-normal text-muted-foreground">
                {data.avgDaysToPay !== null ? 'روز' : 'بدون سابقه'}
              </span>
            </MiniKpi>
          </div>

          {/* روند ماهانه */}
          <Card className="animate-fade-up mb-4">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <GradientIcon icon={BarChart3} tone="brand" />
                روند ماهانه صادرشده و پرداخت‌شده (۱۲ ماه اخیر)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="max-h-96 overflow-y-auto scroll-slim">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead className="text-start text-muted-foreground text-xs">ماه</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">صادرشده</TableHead>
                      <TableHead className="hidden text-start text-muted-foreground text-xs sm:table-cell">نوار صادرشده</TableHead>
                      <TableHead className="text-start text-muted-foreground text-xs">پرداخت‌شده</TableHead>
                      <TableHead className="hidden text-start text-muted-foreground text-xs sm:table-cell">نوار پرداخت‌شده</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {months.map((m) => (
                      <TableRow key={m.key} className="hover:bg-muted/40">
                        <TableCell className="whitespace-nowrap font-medium">{m.label}</TableCell>
                        <TableCell>
                          <span className="text-xs text-muted-foreground">{faNum(m.issuedCount)} فاکتور · </span>
                          {formatToman(m.issuedTotal)}
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <div className="h-2 w-full min-w-16 rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-violet-500"
                              style={{ width: `${Math.round((m.issuedTotal / maxMonth) * 100)}%` }}
                              aria-hidden
                            />
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="text-xs text-muted-foreground">{faNum(m.paidCount)} · </span>
                          {formatToman(m.paidTotal)}
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <div className="h-2 w-full min-w-16 rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-emerald-500"
                              style={{ width: `${Math.round((m.paidTotal / maxMonth) * 100)}%` }}
                              aria-hidden
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          {/* مشتریان برتر */}
          <Card className="animate-fade-up">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2.5 text-base">
                <GradientIcon icon={Crown} tone="amber" />
                مشتریان برتر بر پایه پرداخت (۱۲ ماه اخیر)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              {data.topCustomers.length === 0 ? (
                <EmptyState icon={Crown} title="هنوز پرداختی ثبت نشده" description="با تسویه فاکتورها، مشتریان برتر اینجا رتبه‌بندی می‌شوند." />
              ) : (
                <div className="space-y-2">
                  {data.topCustomers.map((c, i) => {
                    const max = data.topCustomers[0]?.paidTotal || 1
                    return (
                      <div key={c.customerId} className="flex items-center gap-3 rounded-xl border p-3">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-amber-500/15 text-sm font-bold text-amber-700 dark:text-amber-400">
                          {faNum(i + 1)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm font-bold">{c.name}</span>
                            <span className="shrink-0 text-sm font-extrabold">
                              {formatToman(c.paidTotal)}
                              <span className="ms-1 text-xs font-normal text-muted-foreground">تومان</span>
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full rounded-full bg-muted">
                            <div className="h-full rounded-full bg-amber-500" style={{ width: `${Math.round((c.paidTotal / max) * 100)}%` }} aria-hidden />
                          </div>
                          <p className="mt-1 text-[11px] text-muted-foreground">{faNum(c.paidCount)} فاکتور پرداخت‌شده</p>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
              <p className="mt-3 px-1 text-[11px] text-muted-foreground">
                معوق فعلی سازمان: {formatToman(data.overdueTotal)} تومان ({faNum(data.overdueCount)} فاکتور سررسید گذشته)
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
