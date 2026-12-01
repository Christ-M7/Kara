'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman } from '@/lib/money'
import { Gift, Copy, RefreshCw, Users, TrendingUp, Wallet } from 'lucide-react'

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
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Gift className="h-5 w-5" />
            همکاری در فروش
          </CardTitle>
          <CardDescription>
            کد معرف خود را به دیگران بدهید؛ پس از ثبت‌نام سازمان آن‌ها با کد شما، {data.ratePct.toLocaleString('fa-IR')}٪ از اولین
            شارژ اشتراک پولی‌شان به‌عنوان پورسانت ثبت و پس از تایید مالی پرداخت می‌شود.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-48 space-y-1.5">
              <Label htmlFor="affCode">کد معرف شما</Label>
              <div className="flex gap-2">
                <Input id="affCode" dir="ltr" value={data.code} readOnly className="font-mono font-bold tracking-widest" />
                <Button variant="outline" size="icon" onClick={copyCode} aria-label="کپی کد معرف">
                  <Copy className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" onClick={rotate} disabled={rotating} aria-label="ساخت کد جدید">
                  <RefreshCw className={`h-4 w-4 ${rotating ? 'animate-spin' : ''}`} />
                </Button>
              </div>
            </div>
            <Badge variant={data.status === 'ACTIVE' ? 'default' : 'destructive'}>
              {data.status === 'ACTIVE' ? 'فعال' : 'تعلیق‌شده'}
            </Badge>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard icon={Users} label="ارجاع ثبت‌شده" value={data.stats.totalReferrals.toLocaleString('fa-IR')} />
            <StatCard icon={TrendingUp} label="تبدیل به اشتراک" value={data.stats.rewarded.toLocaleString('fa-IR')} />
            <StatCard
              icon={Wallet}
              label="پورسانت تاییدشده"
              value={`${formatToman(data.stats.approvedAmount)} تومان`}
            />
            <StatCard icon={Wallet} label="پورسانت پرداخت‌شده" value={`${formatToman(data.stats.paidAmount)} تومان`} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">ارجاع‌های شما</CardTitle>
        </CardHeader>
        <CardContent>
          {data.referrals.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              هنوز ارجاعی ثبت نشده است. کد معرف را با همکاران و مخاطبانتان به اشتراک بگذارید.
            </p>
          ) : (
            <div className="max-h-96 overflow-y-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-start">سازمان</TableHead>
                    <TableHead className="text-start">وضعیت</TableHead>
                    <TableHead className="text-start">پورسانت</TableHead>
                    <TableHead className="text-start">تاریخ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.referrals.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.orgName ?? '—'}</TableCell>
                      <TableCell>
                        <Badge variant={r.status === 'REJECTED' ? 'destructive' : r.status === 'REWARDED' ? 'default' : 'outline'}>
                          {REFERRAL_STATUS[r.status] ?? r.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {r.commissions.length === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <div className="space-y-0.5">
                            {r.commissions.map((c) => (
                              <p key={c.id} className="text-xs">
                                {formatToman(c.amount)} تومان{' '}
                                <span className="text-muted-foreground">
                                  ({COMMISSION_STATUS[c.status] ?? c.status})
                                </span>
                              </p>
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
    </div>
  )
}

function StatCard({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-background p-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <p className="mt-2 text-lg font-bold">{value}</p>
    </div>
  )
}
