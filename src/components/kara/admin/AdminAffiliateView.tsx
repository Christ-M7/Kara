'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman } from '@/lib/money'
import { Check, X, Banknote } from 'lucide-react'

type AdminAffiliateData = {
  pendingCommissions: number
  affiliates: {
    id: string
    code: string
    status: string
    createdAt: string
    user: { phone: string; name: string | null; status: string }
    stats: { totalReferrals: number; rewarded: number; pendingAmount: number; paidAmount: number }
    referrals: {
      id: string
      status: string
      fraudNote: string | null
      createdAt: string
      orgName: string | null
      referredUser: { phone: string; name: string | null }
      commissions: { id: string; amount: number; rate: number; status: string; createdAt: string }[]
    }[]
  }[]
}

type PendingDecision = {
  commissionId: string
  decision: 'APPROVED' | 'REJECTED' | 'PAID'
}

// پنل ادمین — همکاری در فروش: بررسی کمیسیون‌ها و تصمیم تایید/رد/پرداخت
export function AdminAffiliateView() {
  const [data, setData] = useState<AdminAffiliateData | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState<PendingDecision | null>(null)
  const [note, setNote] = useState('')
  const [acting, setActing] = useState(false)

  const load = useCallback(async () => {
    try {
      const result = await api.get<AdminAffiliateData>('/api/admin/affiliate')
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

  const decide = async () => {
    if (!pending) return
    setActing(true)
    try {
      await api.post('/api/admin/affiliate/decide', {
        commissionId: pending.commissionId,
        decision: pending.decision,
        note: note.trim() || undefined,
      })
      toast.success(
        pending.decision === 'APPROVED'
          ? 'کمیسیون تایید شد'
          : pending.decision === 'REJECTED'
            ? 'کمیسیون رد شد'
            : 'پرداخت پورسانت ثبت شد',
      )
      setPending(null)
      setNote('')
      await load()
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : 'خطای ارتباط با سرور')
    } finally {
      setActing(false)
    }
  }

  if (loading) return <Skeleton className="h-72 w-full" />
  if (!data) return null

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-lg">همکاری در فروش — بررسی پورسانت‌ها</CardTitle>
          <CardDescription>
            {data.pendingCommissions > 0
              ? `${data.pendingCommissions.toLocaleString('fa-IR')} کمیسیون در انتظار بررسی است.`
              : 'کمیسیون در انتظار بررسی وجود ندارد.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.affiliates.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">هنوز هیچ کد معرفی ساخته نشده است.</p>
          ) : (
            <div className="space-y-4">
              {data.affiliates.map((aff) => (
                <div key={aff.id} className="rounded-lg border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="flex items-center gap-2 text-sm font-bold">
                        <span dir="ltr" className="font-mono">{aff.code}</span>
                        <Badge variant={aff.status === 'ACTIVE' ? 'default' : 'destructive'}>
                          {aff.status === 'ACTIVE' ? 'فعال' : 'تعلیق‌شده'}
                        </Badge>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {aff.user.name ?? '—'} · <span dir="ltr">{aff.user.phone}</span>
                      </p>
                    </div>
                    <div className="flex gap-4 text-xs text-muted-foreground">
                      <span>ارجاع: {aff.stats.totalReferrals.toLocaleString('fa-IR')}</span>
                      <span>تبدیل: {aff.stats.rewarded.toLocaleString('fa-IR')}</span>
                      <span>در انتظار: {formatToman(aff.stats.pendingAmount)} ت</span>
                      <span>پرداخت‌شده: {formatToman(aff.stats.paidAmount)} ت</span>
                    </div>
                  </div>

                  {aff.referrals.length > 0 ? (
                    <div className="mt-3 max-h-72 overflow-y-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-start">سازمان</TableHead>
                            <TableHead className="text-start">کاربر معرفی‌شده</TableHead>
                            <TableHead className="text-start">وضعیت</TableHead>
                            <TableHead className="text-start">کمیسیون</TableHead>
                            <TableHead className="text-start">اقدام</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {aff.referrals.map((r) => (
                            <TableRow key={r.id}>
                              <TableCell className="text-sm font-medium">{r.orgName ?? '—'}</TableCell>
                              <TableCell className="text-xs" dir="ltr">
                                {r.referredUser.phone}
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant={
                                    r.status === 'REJECTED' ? 'destructive' : r.status === 'REWARDED' ? 'default' : 'outline'
                                  }
                                >
                                  {r.status === 'ATTRIBUTED' ? 'منتسب' : r.status === 'REWARDED' ? 'تبدیل' : 'رد'}
                                </Badge>
                                {r.fraudNote ? (
                                  <p className="mt-1 text-[10px] text-destructive">{r.fraudNote}</p>
                                ) : null}
                              </TableCell>
                              <TableCell>
                                {r.commissions.length === 0 ? (
                                  <span className="text-xs text-muted-foreground">—</span>
                                ) : (
                                  <div className="space-y-1">
                                    {r.commissions.map((c) => (
                                      <p key={c.id} className="text-xs">
                                        {formatToman(c.amount)} ت · {c.rate}٪ ·{' '}
                                        <span
                                          className={
                                            c.status === 'PENDING_REVIEW'
                                              ? 'text-amber-600'
                                              : c.status === 'REJECTED'
                                                ? 'text-destructive'
                                                : 'text-emerald-600'
                                          }
                                        >
                                          {c.status === 'PENDING_REVIEW'
                                            ? 'در انتظار'
                                            : c.status === 'APPROVED'
                                              ? 'تاییدشده'
                                              : c.status === 'PAID'
                                                ? 'پرداخت‌شده'
                                                : 'ردشده'}
                                        </span>
                                      </p>
                                    ))}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell>
                                {r.commissions
                                  .filter((c) => c.status === 'PENDING_REVIEW' || c.status === 'APPROVED')
                                  .map((c) => (
                                    <div key={c.id} className="flex gap-1">
                                      {c.status === 'PENDING_REVIEW' ? (
                                        <>
                                          <Button
                                            size="icon"
                                            className="h-7 w-7"
                                            variant="outline"
                                            aria-label="تایید"
                                            onClick={() => setPending({ commissionId: c.id, decision: 'APPROVED' })}
                                          >
                                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                                          </Button>
                                          <Button
                                            size="icon"
                                            className="h-7 w-7"
                                            variant="outline"
                                            aria-label="رد"
                                            onClick={() => setPending({ commissionId: c.id, decision: 'REJECTED' })}
                                          >
                                            <X className="h-3.5 w-3.5 text-destructive" />
                                          </Button>
                                        </>
                                      ) : (
                                        <Button
                                          size="sm"
                                          className="h-7 gap-1 px-2 text-xs"
                                          variant="outline"
                                          onClick={() => setPending({ commissionId: c.id, decision: 'PAID' })}
                                        >
                                          <Banknote className="h-3.5 w-3.5" />
                                          پرداخت
                                        </Button>
                                      )}
                                    </div>
                                  ))}
                                {r.commissions.every((c) => c.status !== 'PENDING_REVIEW' && c.status !== 'APPROVED') ? (
                                  <span className="text-xs text-muted-foreground">—</span>
                                ) : null}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-muted-foreground">ارجاعی ثبت نشده است.</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {pending?.decision === 'APPROVED' ? 'تایید کمیسیون' : pending?.decision === 'REJECTED' ? 'رد کمیسیون' : 'ثبت پرداخت پورسانت'}
            </DialogTitle>
            <DialogDescription>
              {pending?.decision === 'PAID'
                ? 'پرداخت پورسانت نهایی است و پس از ثبت، قابل بازگشت نیست.'
                : 'تصمیم شما در لاگ ممیز ثبت می‌شود. یادداشت اختیاری است.'}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder="یادداشت (اختیاری) — مثلاً دلیل رد یا شماره پیگیری پرداخت"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPending(null)} disabled={acting}>
              انصراف
            </Button>
            <Button onClick={decide} disabled={acting}>
              {acting ? 'در حال ثبت...' : 'ثبت تصمیم'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
