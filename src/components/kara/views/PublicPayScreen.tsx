'use client'

// صفحه پرداخت عمومی لینک فاکتور (دلتا ۴.۰-۳) — بدون ورود، فقط با توکن لینک.
// از ریشه برنامه با ?pay=token باز می‌شود (محدودیت محیط: تک‌مسیر /).
// جریان: GET اطلاعات عمومی → دکمه پرداخت شبیه‌ساز → POST → وضعیت موفق.

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, Clock3, Loader2, ShieldCheck, XCircle } from 'lucide-react'
import { formatToman, formatDateFa } from '@/lib/money'
import { INVOICE_STATUS } from '@/lib/labels'
import { type PublicPayInfo } from '@/lib/types'
import { StatusBadge, SubmitButton } from '../bits'

const PAID_STATUSES = new Set(['PAID'])

export function PublicPayScreen({ token, onExit }: { token: string; onExit: () => void }) {
  const [info, setInfo] = useState<PublicPayInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [paying, setPaying] = useState(false)
  const [paidDone, setPaidDone] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/pay/${encodeURIComponent(token)}`, { cache: 'no-store' })
      const body = (await res.json()) as { ok?: boolean; data?: PublicPayInfo; message?: string }
      if (res.ok && body.ok && body.data) {
        setInfo(body.data)
        setError(null)
      } else {
        setError(body.message ?? 'لینک پرداخت معتبر نیست')
      }
    } catch {
      setError('خطای ارتباط با سرور')
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  const pay = async () => {
    setPaying(true)
    try {
      const res = await fetch(`/api/public/pay/${encodeURIComponent(token)}`, { method: 'POST' })
      const body = (await res.json()) as { ok?: boolean; message?: string }
      if (res.ok && body.ok) {
        setPaidDone(true)
        toast.success('پرداخت با موفقیت انجام شد')
        await load()
      } else {
        toast.error(body.message ?? 'پرداخت انجام نشد')
      }
    } catch {
      toast.error('خطای ارتباط با سرور')
    } finally {
      setPaying(false)
    }
  }

  const payable = info ? info.status === 'ISSUED' || info.status === 'SENT' : false
  const alreadyPaid = info ? PAID_STATUSES.has(info.status) : false

  return (
    <div className="min-h-screen bg-background">
      <div className="aurora" aria-hidden />
      <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-4 py-8">
        <div className="mb-4 flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm font-extrabold">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white">ک</span>
            کارا
          </span>
          <button onClick={onExit} className="rounded-lg px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted">
            ورود به سامانه
          </button>
        </div>

        {error ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center dark:border-rose-500/30 dark:bg-rose-500/10">
            <XCircle className="mx-auto h-10 w-10 text-rose-600 dark:text-rose-400" aria-hidden />
            <p className="mt-3 font-bold text-rose-700 dark:text-rose-400">{error}</p>
            <p className="mt-1 text-sm text-muted-foreground">از فرستنده لینک بخواهید لینک جدیدی بسازد.</p>
          </div>
        ) : !info ? (
          <div className="animate-pulse rounded-2xl border bg-card p-8" />
        ) : (
          <div className="rounded-2xl border bg-card p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h1 className="text-lg font-extrabold">
                پرداخت فاکتور {info.invoiceNumber ? info.invoiceNumber.toLocaleString('fa-IR') : '—'}
              </h1>
              <StatusBadge status={info.status} label={INVOICE_STATUS[info.status] ?? info.status} />
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              صادرکننده: <span className="font-medium text-foreground">{info.orgName}</span> · مشتری: {info.customerName}
            </p>

            <div className="mt-4 max-h-56 overflow-y-auto scroll-slim rounded-xl border">
              <table className="w-full text-sm">
                <tbody>
                  {info.items.map((it, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="px-3 py-2">{it.description}</td>
                      <td className="px-3 py-2 text-muted-foreground">{it.quantity.toLocaleString('fa-IR')}×</td>
                      <td className="px-3 py-2 text-end">{formatToman(it.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-3 space-y-1 rounded-xl gradient-brand-soft p-4 text-sm dark:bg-none! dark:bg-primary/10">
              <div className="flex justify-between">
                <span>جمع اقلام</span>
                <span>{formatToman(info.subtotal)} تومان</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>مالیات ({info.taxRate.toLocaleString('fa-IR')}٪)</span>
                <span>{formatToman(info.taxAmount)} تومان</span>
              </div>
              <div className="flex justify-between pt-1 text-base font-extrabold">
                <span>مبلغ قابل پرداخت</span>
                <span className="text-gradient-brand">{formatToman(info.total)} تومان</span>
              </div>
            </div>

            {info.dueDate ? (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock3 className="h-3.5 w-3.5" aria-hidden /> سررسید: {formatDateFa(info.dueDate)}
              </p>
            ) : null}

            <div className="mt-5">
              {paidDone || alreadyPaid ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-5 w-5" aria-hidden />
                  <span className="text-sm font-bold">این فاکتور تسویه شده است — با تشکر از پرداخت شما.</span>
                </div>
              ) : payable ? (
                <SubmitButton onClick={pay} loading={paying} className="w-full sm:w-auto">
                  پرداخت {formatToman(info.total)} تومان (درگاه آزمایشی)
                </SubmitButton>
              ) : (
                <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                  این فاکتور در وضعیت فعلی قابل پرداخت نیست.
                </div>
              )}
              <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                این صفحه از طریق لینک اختصاصی سازمان باز شده است؛ نیازی به حساب کاربری نیست. (درگاه در این محیط شبیه‌سازی شده است)
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
