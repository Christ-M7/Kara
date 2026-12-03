'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman } from '@/lib/money'
import { Banknote, Check, Gift, X } from 'lucide-react'
import { EmptyState, PageHeader, StatusBadge, SubmitButton } from '../bits'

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

// نگاشت وضعیت‌های دامنه به تُن آرورا — فقط لایه نمایش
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

const COMMISSION_LABEL: Record<string, string> = {
  PENDING_REVIEW: 'در انتظار',
  APPROVED: 'تاییدشده',
  PAID: 'پرداخت‌شده',
  REJECTED: 'ردشده',
}

// کلاس هدر و ردیف جدول در زبان «آرورا»
const TH = 'bg-muted/50 text-muted-foreground text-xs'
const TR = 'hover:bg-muted/40 transition'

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
    <div className="space-y-6">
      <div className="aurora" aria-hidden />

      <PageHeader title="همکاری در فروش — بررسی پورسانت‌ها" description="تصمیم تایید/رد/پرداخت برای کمیسیون‌های همکاران؛ هر اقدام در لاگ ممیز ثبت می‌شود">
        {data.pendingCommissions > 0 ? (
          <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 font-medium">
            {data.pendingCommissions.toLocaleString('fa-IR')} کمیسیون در انتظار بررسی
          </Badge>
        ) : null}
      </PageHeader>

      <Card className="animate-fade-up">
        <CardContent className="p-6">
          {data.affiliates.length === 0 ? (
            <EmptyState icon={Gift} title="هنوز هیچ کد معرفی ساخته نشده است" description="با ساخت اولین کد معرف، صف بررسی پورسانت‌ها اینجا شکل می‌گیرد." />
          ) : (
            <div className="space-y-4">
              {data.affiliates.map((aff) => (
                // کارت نرم کهربایی — صف بررسی کمیسیون‌های در انتظار
                <div key={aff.id} className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4 dark:bg-amber-500/[0.05]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="flex items-center gap-2 text-sm font-bold">
                        <span dir="ltr" className="font-mono tracking-wider">{aff.code}</span>
                        <StatusBadge status={aff.status === 'ACTIVE' ? 'ACTIVE' : 'SUSPENDED'} label={aff.status === 'ACTIVE' ? 'فعال' : 'تعلیق‌شده'} />
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {aff.user.name ?? '—'} · <span dir="ltr">{aff.user.phone}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                      <span>ارجاع: {aff.stats.totalReferrals.toLocaleString('fa-IR')}</span>
                      <span>تبدیل: {aff.stats.rewarded.toLocaleString('fa-IR')}</span>
                      <span className="font-semibold text-amber-700 dark:text-amber-400">در انتظار: {formatToman(aff.stats.pendingAmount)} ت</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">پرداخت‌شده: {formatToman(aff.stats.paidAmount)} ت</span>
                    </div>
                  </div>

                  {aff.referrals.length > 0 ? (
                    <div className="mt-3 max-h-72 overflow-y-auto scroll-slim rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className={`text-start ${TH}`}>سازمان</TableHead>
                            <TableHead className={`text-start ${TH}`}>کاربر معرفی‌شده</TableHead>
                            <TableHead className={`text-start ${TH}`}>وضعیت</TableHead>
                            <TableHead className={`text-start ${TH}`}>کمیسیون</TableHead>
                            <TableHead className={`text-start ${TH}`}>اقدام</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {aff.referrals.map((r) => (
                            <TableRow key={r.id} className={TR}>
                              <TableCell className="text-sm font-medium">{r.orgName ?? '—'}</TableCell>
                              <TableCell className="text-xs" dir="ltr">
                                {r.referredUser.phone}
                              </TableCell>
                              <TableCell>
                                <StatusBadge
                                  status={REFERRAL_TONE[r.status] ?? r.status}
                                  label={r.status === 'ATTRIBUTED' ? 'منتسب' : r.status === 'REWARDED' ? 'تبدیل' : 'رد'}
                                />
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
                                      <div key={c.id} className="flex flex-wrap items-center gap-1.5 text-xs">
                                        <span className="font-semibold">{formatToman(c.amount)} ت</span>
                                        <span className="text-muted-foreground">{c.rate.toLocaleString('fa-IR')}٪</span>
                                        <StatusBadge
                                          status={COMMISSION_TONE[c.status] ?? c.status}
                                          label={COMMISSION_LABEL[c.status] ?? c.status}
                                        />
                                      </div>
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
                                          {/* تایید زمردی و رد گلبهی — تصمیم در دیالوگ نهایی می‌شود */}
                                          <Button
                                            size="icon"
                                            className="h-7 w-7 border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
                                            variant="outline"
                                            aria-label="تایید کمیسیون"
                                            onClick={() => setPending({ commissionId: c.id, decision: 'APPROVED' })}
                                          >
                                            <Check className="h-3.5 w-3.5" />
                                          </Button>
                                          <Button
                                            size="icon"
                                            className="h-7 w-7 border-rose-500/40 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                                            variant="outline"
                                            aria-label="رد کمیسیون"
                                            onClick={() => setPending({ commissionId: c.id, decision: 'REJECTED' })}
                                          >
                                            <X className="h-3.5 w-3.5" />
                                          </Button>
                                        </>
                                      ) : (
                                        <Button
                                          size="sm"
                                          className="h-7 gap-1 border-emerald-500/40 px-2 text-xs text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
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
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)} disabled={acting}>
              انصراف
            </Button>
            <SubmitButton onClick={decide} loading={acting}>
              ثبت تصمیم
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
