'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'
import { api, ApiClientError, saveSession } from '@/lib/client/api'
import { KeyRound, Smartphone } from 'lucide-react'

type Step = 'phone' | 'otp'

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
    <div className="min-h-screen flex flex-col bg-muted/40">
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md space-y-4">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground text-2xl font-black">
              ک
            </div>
            <h1 className="text-2xl font-bold">کارا</h1>
            <p className="text-sm text-muted-foreground">اداره مجازی کسب‌وکار کوچک — اسکلت MVP نسخه ۲.۰</p>
          </div>

          <Card>
            <CardHeader className="pb-4">
              <CardTitle className="text-lg flex items-center gap-2">
                {step === 'phone' ? <Smartphone className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
                {step === 'phone' ? 'ورود یا ثبت‌نام' : 'تایید کد پیامکی'}
              </CardTitle>
              <CardDescription>
                {step === 'phone'
                  ? 'شماره موبایل خود را وارد کنید؛ کد ۶ رقمی پیامک می‌شود.'
                  : `کد ۶ رقمی ارسال‌شده به ${phone} را وارد کنید.`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {step === 'phone' ? (
                <div className="space-y-2">
                  <Label htmlFor="phone">شماره موبایل</Label>
                  <Input
                    id="phone"
                    dir="ltr"
                    inputMode="numeric"
                    placeholder="09xxxxxxxxx"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && phone.trim()) requestOtp()
                    }}
                  />
                  <Button className="w-full" onClick={requestOtp} disabled={loading || !phone.trim()}>
                    {loading ? 'در حال ارسال...' : 'دریافت کد'}
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex justify-center" dir="ltr">
                    <InputOTP maxLength={6} value={code} onChange={setCode}>
                      <InputOTPGroup>
                        <InputOTPSlot index={0} />
                        <InputOTPSlot index={1} />
                        <InputOTPSlot index={2} />
                        <InputOTPSlot index={3} />
                        <InputOTPSlot index={4} />
                        <InputOTPSlot index={5} />
                      </InputOTPGroup>
                    </InputOTP>
                  </div>
                  {devCode ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-center text-sm text-amber-900">
                      محیط آزمایشی — پیامک شبیه‌سازی شده است؛ کد: <span className="font-bold tracking-widest" dir="ltr">{devCode}</span>
                    </div>
                  ) : null}
                  <Button className="w-full" onClick={verify} disabled={loading || code.length !== 6}>
                    {loading ? 'در حال بررسی...' : 'تایید و ورود'}
                  </Button>
                  <div className="flex items-center justify-between text-sm">
                    <Button variant="link" className="p-0 h-auto" onClick={() => setStep('phone')} disabled={loading}>
                      تغییر شماره
                    </Button>
                    <Button
                      variant="link"
                      className="p-0 h-auto"
                      onClick={requestOtp}
                      disabled={loading || cooldown > 0}
                    >
                      {cooldown > 0 ? `ارسال مجدد تا ${cooldown} ثانیه` : 'ارسال مجدد کد'}
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-dashed bg-muted/50">
            <CardContent className="p-4 text-xs leading-6 text-muted-foreground">
              <p className="font-semibold text-foreground mb-1">راهنمای آزمایش اسکلت</p>
              <p>پیلوت کاربر عادی: هر شماره موبایل دیگر (مثلاً ۰۹۱۲۱۲۳۴۵۶۷)</p>
              <p>پنل ادمین با شماره ابرادمین: <span dir="ltr" className="font-bold">09120000000</span></p>
              <p className="mt-1">در این اسکلت: پیامک، درگاه پرداخت و سامانه مؤدیان شبیه‌سازی شده‌اند و کد در همین صفحه نمایش داده می‌شود.</p>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  )
}
