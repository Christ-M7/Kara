'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman } from '@/lib/money'
import { type LucideIcon, Coins, Copy, Gift, Link2, MousePointerClick, RefreshCw, UserPlus, Users, Wallet } from 'lucide-react'
import { EmptyState, GradientIcon, StatusBadge } from '../bits'

type AffiliateMe = {
  code: string
  status: string
  ratePct: number
  stats: {
    totalReferrals: number
    rewarded: number
    pendingCommissions: number
    approvedAmount: number
    paidAmount: number
  }
  referrals: {
    id: string
    status: string
    createdAt: string
    orgName: string | null
    commissions: { id: string; amount: number; rate: number; status: string; createdAt: string }[]
  }[]
}

const REFERRAL_STATUS: Record<string, string> = {
  ATTRIBUTED: 'منتسب‌شده',
  REWARDED: 'تبدیل‌شده',
  REJECTED: 'ردشده',
}

const COMMISSION_STATUS: Record<string, string> = {
  PENDING_REVIEW: 'در انتظار بررسی',
  APPROVED: 'تاییدشده',
  PAID: 'پرداخت‌شده',
  REJECTED: 'ردشده',
}

// نگاشت وضعیت‌های دامنه به تُن آرورا — فقط لایه نمایش، منطق دست‌نخورده
const REFERRAL_TONE: Record<string, string> = {
  ATTRIBUTED: 'PENDING',
  REWARDED: 'SUCCESS',
  REJECTED: 'FAILED',
}

const COMMISSION_TONE: Record<string, string> = {
  PENDING_REVIEW: 'PENDING',
  APPROVED: 'SUCCESS',
  PAID: 'PAID',
  REJECTED: 'FAILED',
}

// کلاس هدر و ردیف جدول در زبان «آرورا»
const TH = 'bg-muted/50 text-muted-foreground text-xs'
const TR = 'hover:bg-muted/40 transition'

// نمای ماژول همکاری در فروش — کد معرف، آمار و ارجاع‌ها
export function AffiliateView() {
  const [data, setData] = useState<AffiliateMe | null>(null)
  const [loading, setLoading] = useState(true)
  const [rotating, setRotating] = useState(false)

  const load = useCallback(async () => {
    try {
      const result = await api.get<AffiliateMe>('/api/affiliate/me')
      setData(result)
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : 'خطای ارتباط با سرور')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const rotate = async () => {
    if (!data) return
    if (data.stats.rewarded > 0) {
      toast.error('کد فعلی دارای ارجاع تبدیل‌شده است و قابل چرخش نیست')
      return
    }
    setRotating(true)
    try {
      const result = await api.post<{ code: string; rotated: boolean }>('/api/affiliate/code', { rotate: true })
      toast.success(`کد جدید ساخته شد: ${result.code}`)
      await load()
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : 'خطای ارتباط با سرور')
    } finally {
      setRotating(false)
    }
  }

  const copyCode = async () => {
    if (!data) return
    try {
      await navigator.clipboard.writeText(data.code)
      toast.success('کد معرف کپی شد')
    } catch {
      toast.error('کپی ناموفق بود')
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (!data) return null

  return (
    <div className="space-y-6">
      <div className="aurora" aria-hidden />

      {/* کارت گرادیانی کد معرف — صدر نما */}
      <Card className="gradient-brand text-white border-0 glow-brand animate-fade-up">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-3">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 backdrop-blur-sm"
              aria-hidden
            >
              <Link2 className="h-5 w-5" />
            </span>
            <div>
              <CardTitle className="text-lg text-white">همکاری در فروش</CardTitle>
              <CardDescription className="text-white/80">
                کد معرف خود را به دیگران بدهید؛ پس از ثبت‌نام سازمان آن‌ها با کد شما، {data.ratePct.toLocaleString('fa-IR')}٪ از
                اولین شارژ اشتراک پولی‌شان به‌عنوان پورسانت ثبت و پس از تایید مالی پرداخت می‌شود.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <div
              dir="ltr"
              className="flex h-11 min-w-56 flex-1 items-center rounded-lg bg-white/15 px-4 font-mono text-lg font-bold tracking-widest backdrop-blur-sm sm:max-w-xs"
            >
              {data.code}
            </div>
            <Button
              size="icon"
              onClick={copyCode}
              aria-label="کپی کد معرف"
              className="border-0 bg-white/15 text-white hover:bg-white/25"
            >
              <Copy className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              onClick={rotate}
              disabled={rotating}
              aria-label="ساخت کد جدید"
              className="border-0 bg-white/15 text-white hover:bg-white/25"
            >
              <RefreshCw className={`h-4 w-4 ${rotating ? 'animate-spin' : ''}`} />
            </Button>
            <Badge variant="outline" className="border-white/30 bg-white/15 text-white">
              {data.status === 'ACTIVE' ? 'فعال' : 'تعلیق‌شده'}
            </Badge>
          </div>

          {/* سه شاخص کلیدی همکاری — کلیک/ثبت‌نام/کمیسیون */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard icon={MousePointerClick} tone="brand" label="ارجاع ثبت‌شده" value={data.stats.totalReferrals.toLocaleString('fa-IR')} />
            <KpiCard icon={UserPlus} tone="amber" label="تبدیل به اشتراک" value={data.stats.rewarded.toLocaleString('fa-IR')} />
            <KpiCard
              icon={Coins}
              tone="emerald"
              label="پورسانت تاییدشده"
              value={`${formatToman(data.stats.approvedAmount)} تومان`}
            />
            <KpiCard
              icon={Wallet}
              tone="emerald"
              label="پورسانت پرداخت‌شده"
              value={`${formatToman(data.stats.paidAmount)} تومان`}
            />
          </div>
        </CardContent>
      </Card>

      <Card className="animate-fade-up">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">ارجاع‌های شما</CardTitle>
        </CardHeader>
        <CardContent>
          {data.referrals.length === 0 ? (
            <EmptyState
              icon={Users}
              title="هنوز ارجاعی ثبت نشده است"
              description="کد معرف را با همکاران و مخاطبانتان به اشتراک بگذارید."
            />
          ) : (
            <div className="max-h-96 overflow-y-auto scroll-slim rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={`text-start ${TH}`}>سازمان</TableHead>
                    <TableHead className={`text-start ${TH}`}>وضعیت</TableHead>
                    <TableHead className={`text-start ${TH}`}>پورسانت</TableHead>
                    <TableHead className={`text-start ${TH}`}>تاریخ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.referrals.map((r) => (
                    <TableRow key={r.id} className={TR}>
                      <TableCell className="font-medium">{r.orgName ?? '—'}</TableCell>
                      <TableCell>
                        <StatusBadge
                          status={REFERRAL_TONE[r.status] ?? r.status}
                          label={REFERRAL_STATUS[r.status] ?? r.status}
                        />
                      </TableCell>
                      <TableCell>
                        {r.commissions.length === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <div className="space-y-1">
                            {r.commissions.map((c) => (
                              <div key={c.id} className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="font-semibold">{formatToman(c.amount)} تومان</span>
                                <StatusBadge
                                  status={COMMISSION_TONE[c.status] ?? c.status}
                                  label={COMMISSION_STATUS[c.status] ?? c.status}
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {new Date(r.createdAt).toLocaleDateString('fa-IR')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* قوانین پورسانت — کارت با حاشیه گرادیانی */}
      <Card className="gradient-border animate-fade-up">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Gift className="h-4.5 w-4.5 text-primary" aria-hidden />
            قوانین پورسانت
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="list-inside list-disc space-y-2 text-sm text-muted-foreground">
            <li>
              نرخ پورسانت شما {data.ratePct.toLocaleString('fa-IR')}٪ از اولین شارژ اشتراک پولی هر سازمان معرفی‌شده است.
            </li>
            <li>پورسانت پس از تایید مدیر مالی ثبت و در چرخه پرداخت واریز می‌شود.</li>
            <li>کد معرفی که دارای ارجاع تبدیل‌شده باشد، قابل چرخش و تغییر نیست.</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}

// کارت شاخص با نشان گرادیانی — لحن‌ها: brand/amber/emerald
function KpiCard({
  icon,
  tone,
  label,
  value,
}: {
  icon: LucideIcon
  tone: 'brand' | 'amber' | 'emerald'
  label: string
  value: string
}) {
  return (
    <div className="card-hover rounded-xl border bg-background p-4 text-foreground">
      <div className="flex items-center gap-2.5">
        <GradientIcon icon={icon} tone={tone} />
        <span className="text-xs text-muted-foreground">{label}</span>
      </div>
      <p className="mt-2.5 text-lg font-bold text-foreground">{value}</p>
    </div>
  )
}
