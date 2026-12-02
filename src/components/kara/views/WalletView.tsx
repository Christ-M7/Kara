'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateTimeFa, formatToman, parseAmount } from '@/lib/money'
import { TXN_KIND, TXN_STATUS } from '@/lib/labels'
import { WALLET_TOPUP_CAP } from '@/lib/wallet-cap'
import { type LedgerEntry, type Me, type Txn } from '@/lib/types'
import { Banknote, BookText, CreditCard, Hourglass, Landmark, Wallet as WalletIcon } from 'lucide-react'
import { EmptyState, GradientIcon, Money, PageHeader, StatusBadge, SubmitButton } from '../bits'

const WALLET_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT']

// کیف پول سازمانی: شارژ درگاه (سقف ۵ میلیون)، حواله بانکی، دفترچه دوطرفه
export function WalletView({ me, onRefreshMe }: { me: Me; onRefreshMe: () => Promise<void> }) {
  const [balance, setBalance] = useState<number | null>(null)
  const [entries, setEntries] = useState<LedgerEntry[]>([])
  const [pending, setPending] = useState<Txn[]>([])
  const [topupOpen, setTopupOpen] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)

  const canManage = WALLET_ROLES.includes(me.org?.role ?? '')

  const load = useCallback(async () => {
    try {
      const data = await api.get<{ balance: number; entries: LedgerEntry[]; pending: Txn[] }>('/api/wallet')
      setBalance(data.balance)
      setEntries(data.entries)
      setPending(data.pending)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    }
  }, [])

  useEffect(() => {
    api
      .get<{ balance: number; entries: LedgerEntry[]; pending: Txn[] }>('/api/wallet')
      .then((data) => {
        setBalance(data.balance)
        setEntries(data.entries)
        setPending(data.pending)
      })
      .catch((e) => {
        toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      })
  }, [])

  return (
    <div>
      {/* صحنه آرورا — هاله پس‌زمینه مختص این نما */}
      <div className="aurora" aria-hidden />

      <PageHeader title="کیف پول سازمان" description="شارژ زیر سقف با درگاه؛ بالای سقف با فاکتور رسمی و تایید مالی" />

      {/* کارت بزرگ موجودی — گرادیان زمردی، نماد پول */}
      <Card className="gradient-emerald border-0 text-white glow-brand animate-fade-up">
        <CardContent className="flex flex-col gap-5 p-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            {/* آیکون شیشه‌ای سفید روی گرادیان */}
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white" aria-hidden>
              <WalletIcon className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-medium text-white/80">موجودی کیف پول سازمانی</p>
              <p className="mt-1 text-3xl font-extrabold">
                {balance === null ? '—' : `${formatToman(balance)} تومان`}
              </p>
              <p className="mt-2 text-xs text-white/75">
                سقف هر پرداخت درگاه: {formatToman(WALLET_TOPUP_CAP)} تومان
              </p>
            </div>
          </div>
          {canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="ghost" className="bg-white/15 text-white hover:bg-white/25 hover:text-white" onClick={() => setTopupOpen(true)}>
                <CreditCard className="me-2 h-4 w-4" />
                شارژ با درگاه
              </Button>
              <Button variant="ghost" className="bg-white/15 text-white hover:bg-white/25 hover:text-white" onClick={() => setTransferOpen(true)}>
                <Landmark className="me-2 h-4 w-4" />
                ثبت حواله بانکی
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* تراکنش‌های در جریان */}
      <Card className="mt-6 animate-fade-up">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2.5 text-base">
            <GradientIcon icon={Hourglass} tone="amber" />
            تراکنش‌های در جریان
          </CardTitle>
          <CardDescription>پرداخت‌های در انتظار و حواله‌های در انتظار تایید مالی</CardDescription>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">تراکنش در جریانی وجود ندارد.</p>
          ) : (
            <div className="max-h-56 space-y-2 overflow-y-auto scroll-slim">
              {pending.map((t) => (
                <div key={t.id} className="flex items-center justify-between rounded-lg border p-3 text-sm transition-colors hover:bg-muted/40">
                  <div>
                    <p className="font-medium">
                      {TXN_KIND[t.kind]} · <Money value={t.amount} />
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t.gatewayRef ? `شناسه: ${t.gatewayRef} · ` : ''}
                      {formatDateTimeFa(t.createdAt)}
                    </p>
                  </div>
                  <StatusBadge status={t.status} label={TXN_STATUS[t.status]} />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* دفترچه دوطرفه */}
      <Card className="mt-6 animate-fade-up">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2.5 text-base">
            <GradientIcon icon={BookText} tone="brand" />
            دفترچه دوطرفه — ۱۰۰ رکورد آخر
          </CardTitle>
          <CardDescription>هر تغییر موجودی با جفت بدهکار/بستانکار قابل ردیابی است</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {entries.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={Banknote}
                title="دفترچه خالی است"
                description="با اولین شارژ کیف پول، اولین جفت بدهکار/بستانکار ثبت می‌شود."
                action={
                  canManage ? (
                    <Button onClick={() => setTopupOpen(true)}>
                      <CreditCard className="me-2 h-4 w-4" />
                      شارژ کیف پول
                    </Button>
                  ) : null
                }
              />
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead className="text-start text-muted-foreground text-xs">نوع</TableHead>
                    <TableHead className="text-start text-muted-foreground text-xs">وضعیت</TableHead>
                    <TableHead className="text-start text-muted-foreground text-xs">حساب</TableHead>
                    <TableHead className="text-start text-muted-foreground text-xs">بدهکار</TableHead>
                    <TableHead className="text-start text-muted-foreground text-xs">بستانکار</TableHead>
                    <TableHead className="text-start text-muted-foreground text-xs">زمان</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.map((e) => (
                    <TableRow key={e.id} className="hover:bg-muted/40">
                      <TableCell className="font-medium">{TXN_KIND[e.txn.kind] ?? e.txn.kind}</TableCell>
                      <TableCell>
                        <StatusBadge status={e.txn.status} label={TXN_STATUS[e.txn.status]} />
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground" dir="ltr">
                        {e.accountCode}
                      </TableCell>
                      <TableCell className="text-emerald-700 dark:text-emerald-400">{e.debit > 0 ? formatToman(e.debit) : '—'}</TableCell>
                      <TableCell className="text-rose-700 dark:text-rose-400">{e.credit > 0 ? formatToman(e.credit) : '—'}</TableCell>
                      <TableCell className="text-xs">{formatDateTimeFa(e.createdAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {topupOpen ? <TopupDialog onClose={() => setTopupOpen(false)} onDone={async () => { setTopupOpen(false); await load(); await onRefreshMe() }} /> : null}
      {transferOpen ? <TransferDialog onClose={() => setTransferOpen(false)} onDone={async () => { setTransferOpen(false); await load() }} /> : null}
    </div>
  )
}

// شارژ از درگاه شبیه‌ساز — دو مرحله: ثبت → درگاه آزمایشی → تایید
function TopupDialog({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const [amount, setAmount] = useState('')
  const [step, setStep] = useState<'amount' | 'gateway'>('amount')
  const [ref, setRef] = useState<string | null>(null)
  const [confirmAmount, setConfirmAmount] = useState(0)
  const [loading, setLoading] = useState(false)

  const startTopup = async () => {
    const parsed = parseAmount(amount)
    if (!parsed) {
      toast.error('مبلغ نامعتبر است')
      return
    }
    if (parsed > WALLET_TOPUP_CAP) {
      toast.error(`سقف درگاه ${formatToman(WALLET_TOPUP_CAP)} تومان است؛ از «حواله بانکی» استفاده کنید`)
      return
    }
    setLoading(true)
    try {
      const data = await api.post<{ ref: string; amount: number }>('/api/wallet/topup', { amount: parsed })
      setRef(data.ref)
      setConfirmAmount(data.amount)
      setStep('gateway')
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setLoading(false)
    }
  }

  const confirmGateway = async () => {
    setLoading(true)
    try {
      await api.post('/api/wallet/topup/confirm', { ref })
      toast.success('شارژ کیف پول موفق بود')
      await onDone()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        {step === 'amount' ? (
          <>
            <DialogHeader>
              <DialogTitle>شارژ کیف پول از درگاه</DialogTitle>
              <DialogDescription>
                درگاه پرداخت در این اسکلت شبیه‌سازی شده است. سقف هر تراکنش {formatToman(WALLET_TOPUP_CAP)} تومان.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="topupAmount">مبلغ (تومان)</Label>
              <Input
                id="topupAmount"
                dir="ltr"
                inputMode="numeric"
                placeholder="مثلاً 2000000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                انصراف
              </Button>
              <SubmitButton onClick={startTopup} loading={loading}>
                ادامه به درگاه
              </SubmitButton>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>درگاه پرداخت آزمایشی</DialogTitle>
              <DialogDescription>
                شناسه پرداخت: {ref} — مبلغ: {formatToman(confirmAmount)} تومان. در محیط واقعی این صفحه بانک است.
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-xl border-2 border-dashed p-6 text-center">
              <CreditCard className="mx-auto h-10 w-10 text-muted-foreground" />
              <p className="mt-2 text-sm text-muted-foreground">شبیه‌ساز درگاه — پرداخت را تایید کنید</p>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                انصراف
              </Button>
              <SubmitButton onClick={confirmGateway} loading={loading} className="gradient-emerald text-white hover:brightness-110">
                پرداخت موفق (شبیه‌سازی)
              </SubmitButton>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

// حواله بانکی — مسیر مبالغ بالای سقف؛ نیازمند تایید ادمین مالی
function TransferDialog({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const [amount, setAmount] = useState('')
  const [bankRef, setBankRef] = useState('')
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async () => {
    const parsed = parseAmount(amount)
    if (!parsed) {
      toast.error('مبلغ نامعتبر است')
      return
    }
    setLoading(true)
    try {
      await api.post('/api/wallet/transfer', { amount: parsed, bankRef, note })
      toast.success('حواله ثبت شد و در انتظار تایید مدیر مالی است')
      await onDone()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>ثبت حواله بانکی</DialogTitle>
          <DialogDescription>
            برای مبالغ بالای سقف درگاه یا پرداخت شرکتی؛ پس از تایید مدیر مالی، کیف پول شارژ می‌شود.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="trAmount">مبلغ (تومان)</Label>
            <Input id="trAmount" dir="ltr" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trRef">شماره پیگیری حواله (اختیاری)</Label>
            <Input id="trRef" dir="ltr" value={bankRef} onChange={(e) => setBankRef(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trNote">یادداشت (اختیاری)</Label>
            <Input id="trNote" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            انصراف
          </Button>
          <SubmitButton onClick={submit} loading={loading}>
            ثبت و ارجاع به مالی
          </SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
