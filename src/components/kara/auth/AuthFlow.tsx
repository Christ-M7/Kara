'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'
import { api, ApiClientError, saveSession } from '@/lib/client/api'
import { cn } from '@/lib/utils'
import {
  Check,
  FileText,
  Gift,
  KeyRound,
  Loader2,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react'

type Step = 'phone' | 'otp'

// تبدیل ارقام لاتین به فارسی — نمایش تایمر با اعداد fa-IR
function toFa(value: number): string {
  return String(value).replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)])
}

// ارزش‌های محصول برای ستون برند دسکتاپ
const BRAND_FEATURES = [
  { icon: Users, label: 'CRM ساده' },
  { icon: FileText, label: 'فاکتور با اتصال مؤدیان' },
  { icon: Wallet, label: 'کیف پول سازمانی و تمدید خودکار' },
  { icon: Sparkles, label: 'دستیار هوشمند تحلیل کسب‌وکار' },
  { icon: Gift, label: 'همکاری در فروش و کد معرف' },
]

// ستون برند — فقط دسکتاپ؛ پس‌زمینه گرادیان برند با بلوک‌های شیشه‌ای و ورود مرحله‌ای
function BrandPanel() {
  return (
    <aside className="gradient-brand relative hidden flex-1 flex-col justify-between overflow-hidden p-10 lg:flex xl:p-14">
      {/* هاله تزئینی ملایم روی گرادیان */}
      <div aria-hidden className="absolute -top-24 -start-24 h-80 w-80 rounded-full bg-white/10 blur-3xl" />

      <div className="relative">
        {/* بلوک برند — لوگو، نام و شعار */}
        <div className="animate-fade-up">
          <div className="glass glow-brand flex h-16 w-16 items-center justify-center rounded-2xl text-3xl font-black text-purple-950 dark:text-white">
            ک
          </div>
          <h1 className="mt-6 text-5xl font-extrabold tracking-tight text-white xl:text-6xl">کارا</h1>
          <p className="mt-4 max-w-md text-base leading-7 text-white/85">
            اداره مجازی کسب‌وکار شما — از ثبت مشتری تا فاکتور مؤدیان، همه در یک پنل
          </p>
        </div>

        {/* فهرست ارزش‌ها — آیکون هر مورد در مربع شیشه‌ای */}
        <ul className="mt-10 space-y-3.5">
          {BRAND_FEATURES.map((feature, index) => (
            <li
              key={feature.label}
              className="flex animate-fade-up items-center gap-3"
              style={{ animationDelay: `${160 + index * 90}ms` }}
            >
              <span className="glass flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                <feature.icon className="h-5 w-5 text-purple-950 dark:text-white" aria-hidden />
              </span>
              <span className="text-sm font-medium text-white/95">{feature.label}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* پانویس شبیه‌سازی — متن کوچک شیشه‌ای */}
      <p
        className="glass relative animate-fade-up rounded-2xl px-4 py-3 text-xs leading-6 text-purple-950/80 dark:text-white/80"
        style={{ animationDelay: '640ms' }}
      >
        مخصوص کسب‌وکارهای کوچک ایرانی · پیامک و درگاه در این محیط شبیه‌سازی شده‌اند
      </p>
    </aside>
  )
}

// نشانگر دو مرحله‌ای ورود — دو دایره با خط اتصال؛ گام فعال با گرادیان برند
function StepDots({ step }: { step: Step }) {
  return (
    <div aria-label="مراحل ورود" className="flex items-center justify-center gap-2.5 text-xs">
      <span
        aria-current={step === 'phone' ? 'step' : undefined}
        className="gradient-brand glow-brand flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold text-white"
      >
        {step === 'otp' ? <Check className="h-3.5 w-3.5" aria-hidden /> : '۱'}
      </span>
      <span className={cn('font-medium', step === 'phone' ? 'text-foreground' : 'text-muted-foreground')}>
        شماره موبایل
      </span>
      <span aria-hidden className={cn('h-0.5 w-10 rounded-full', step === 'otp' ? 'gradient-brand' : 'bg-border')} />
      <span
        aria-current={step === 'otp' ? 'step' : undefined}
        className={cn(
          'flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold',
          step === 'otp'
            ? 'gradient-brand glow-brand text-white'
            : 'border border-border bg-muted text-muted-foreground',
        )}
      >
        ۲
      </span>
      <span className={cn('font-medium', step === 'otp' ? 'text-foreground' : 'text-muted-foreground')}>
        کد تایید
      </span>
    </div>
  )
}

// استایل سلول‌های OTP — rounded-xl بزرگ‌تر با فوکوس گرادیانی (حلقه بنفش برند)
const OTP_SLOT_CLASS =
  'h-12 w-11 rounded-xl border text-lg font-bold first:rounded-xl last:rounded-xl data-[active=true]:border-primary/70 data-[active=true]:ring-4 data-[active=true]:ring-primary/30 dark:data-[active=true]:border-primary/60 dark:data-[active=true]:ring-primary/30'

// جریان ثبت‌نام/ورود با OTP — سه گام: شماره، کد، ساخت سازمان
export function AuthFlow({ onDone }: { onDone: () => Promise<void> }) {
  const [step, setStep] = useState<Step>('phone')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [devCode, setDevCode] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  const requestOtp = async () => {
    setLoading(true)
    try {
      const data = await api.post<{ devCode?: string }>('/api/auth/otp', { phone })
      setDevCode(data.devCode ?? null)
      setStep('otp')
      setCooldown(60)
      const timer = setInterval(() => {
        setCooldown((c) => {
          if (c <= 1) clearInterval(timer)
          return c - 1
        })
      }, 1000)
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : 'خطای ارتباط با سرور')
    } finally {
      setLoading(false)
    }
  }

  const verify = async () => {
    setLoading(true)
    try {
      const data = await api.post<{ accessToken?: string; refreshToken?: string }>('/api/auth/verify', {
        phone,
        code,
      })
      // ذخیره توکن‌ها برای بسترهای بلاک‌کننده کوکی (iframe پیش‌نمایش)
      saveSession(data.accessToken, data.refreshToken)
      toast.success('ورود موفق')
      await onDone()
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : 'خطای ارتباط با سرور')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen">
      {/* صحنه آرورا — هاله‌های گرادیانی پس‌زمینه */}
      <div className="aurora" aria-hidden />

      {/* ستون برند — فقط دسکتاپ، در RTL سمت راست */}
      <BrandPanel />

      {/* ستون فرم — همیشه نمایان، مرکز عمودی */}
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-8 lg:px-12">
        {/* هدر گرادیانی فشرده — فقط موبایل */}
        <div className="gradient-brand glow-brand mb-8 flex animate-fade-up items-center gap-3 rounded-2xl px-5 py-3 text-white shadow-lg lg:hidden">
          <span className="glass flex h-9 w-9 items-center justify-center rounded-xl text-lg font-black text-purple-950 dark:text-white">
            ک
          </span>
          <span className="text-lg font-extrabold">کارا</span>
        </div>

        {/* کارت فرم — قاب گرادیانی و شیشه فقط در دسکتاپ (بازسازی با ابزارهای استاندارد تا در موبایل بدون قاب باشد) */}
        <Card
          className={cn(
            'w-full max-w-md gap-0 rounded-none border-0 bg-transparent p-0 shadow-none',
            'lg:rounded-[1.75rem] lg:bg-linear-to-br lg:from-primary/60 lg:via-fuchsia-500/40 lg:to-emerald-500/30 lg:p-px',
            'lg:shadow-2xl lg:shadow-primary/20 dark:lg:shadow-primary/10',
          )}
        >
          <div className="animate-fade-up px-1 py-2 sm:px-6 sm:py-7 lg:rounded-[calc(1.75rem_-_1px)] lg:bg-card/80 lg:px-8 lg:py-9 lg:backdrop-blur-2xl dark:lg:bg-card/70">
            <StepDots step={step} />

            {step === 'phone' ? (
              <div key="phone" className="mt-7 animate-fade-up space-y-5">
                <div className="space-y-1.5">
                  <h2 className="flex items-center gap-2 text-xl font-extrabold">
                    <Smartphone className="h-5 w-5 text-primary" aria-hidden />
                    ورود / ثبت‌نام
                  </h2>
                  <p className="text-sm leading-6 text-muted-foreground">
                    شماره موبایل خود را وارد کنید؛ کد ۶ رقمی پیامک می‌شود.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="phone" className="text-sm font-medium">
                    شماره موبایل
                  </Label>
                  <Input
                    id="phone"
                    dir="ltr"
                    inputMode="numeric"
                    placeholder="09xxxxxxxxx"
                    className="h-11 rounded-xl"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && phone.trim()) requestOtp()
                    }}
                  />
                  {/* خطای اعتبارسنجی نمایشی — متن گلبهی، بدون alert */}
                  {phone.trim() && !/^09\d{9}$/.test(phone.trim()) ? (
                    <p className="text-xs text-rose-600 dark:text-rose-400">
                      شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد.
                    </p>
                  ) : null}
                </div>

                <Button
                  size="lg"
                  className="h-11 w-full rounded-xl text-base"
                  onClick={requestOtp}
                  disabled={loading || !phone.trim()}
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      در حال ارسال...
                    </>
                  ) : (
                    'ادامه'
                  )}
                </Button>
              </div>
            ) : (
              <div key="otp" className="mt-7 animate-fade-up space-y-5">
                <div className="space-y-1.5">
                  <h2 className="flex items-center gap-2 text-xl font-extrabold">
                    <KeyRound className="h-5 w-5 text-primary" aria-hidden />
                    کد تایید پیامک شد
                  </h2>
                  <p className="text-sm leading-6 text-muted-foreground">
                    کد ۶ رقمی به <span dir="ltr" className="font-bold text-foreground">{phone}</span> ارسال شد.
                  </p>
                </div>

                <div className="flex justify-center" dir="ltr">
                  <InputOTP maxLength={6} value={code} onChange={setCode}>
                    <InputOTPGroup>
                      {Array.from({ length: 6 }, (_, index) => (
                        <InputOTPSlot key={index} index={index} className={OTP_SLOT_CLASS} />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                </div>

                {devCode ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-center text-xs leading-6 text-amber-800 dark:text-amber-300">
                    محیط آزمایشی — پیامک شبیه‌سازی شده است؛ کد:{' '}
                    <span className="font-bold tracking-widest" dir="ltr">{devCode}</span>
                  </div>
                ) : null}

                <Button
                  size="lg"
                  className="h-11 w-full rounded-xl text-base"
                  onClick={verify}
                  disabled={loading || code.length !== 6}
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      در حال بررسی...
                    </>
                  ) : (
                    'تایید و ورود'
                  )}
                </Button>

                <div className="flex items-center justify-between text-sm">
                  <Button variant="link" className="h-auto p-0" onClick={() => setStep('phone')} disabled={loading}>
                    ویرایش شماره
                  </Button>
                  <Button
                    variant="link"
                    className="h-auto p-0"
                    onClick={requestOtp}
                    disabled={loading || cooldown > 0}
                  >
                    {cooldown > 0 ? `ارسال مجدد تا ${toFa(cooldown)} ثانیه` : 'ارسال مجدد کد'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* راهنمای آزمایش اسکلت */}
        <div
          className="mt-4 w-full max-w-md animate-fade-up rounded-2xl border border-dashed bg-muted/50 p-4 text-xs leading-6 text-muted-foreground"
          style={{ animationDelay: '150ms' }}
        >
          <p className="mb-1 font-semibold text-foreground">راهنمای آزمایش اسکلت</p>
          <p>پیلوت کاربر عادی: هر شماره موبایل دیگر (مثلاً ۰۹۱۲۱۲۳۴۵۶۷)</p>
          <p>
            پنل ادمین با شماره ابرادمین: <span dir="ltr" className="font-bold">09120000000</span>
          </p>
          <p className="mt-1">
            در این اسکلت: پیامک، درگاه پرداخت و سامانه مؤدیان شبیه‌سازی شده‌اند و کد در همین صفحه نمایش داده می‌شود.
          </p>
        </div>
      </main>
    </div>
  )
}
