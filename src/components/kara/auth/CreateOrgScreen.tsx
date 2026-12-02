'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, ApiClientError } from '@/lib/client/api'
import { cn } from '@/lib/utils'
import {
  BadgeCheck,
  Building2,
  FileText,
  Gift,
  Loader2,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react'

// ارزش‌های محصول برای ستون برند دسکتاپ
const BRAND_FEATURES = [
  { icon: Users, label: 'CRM ساده' },
  { icon: FileText, label: 'فاکتور با اتصال مؤدیان' },
  { icon: Wallet, label: 'کیف پول سازمانی و تمدید خودکار' },
  { icon: Sparkles, label: 'دستیار هوشمند تحلیل کسب‌وکار' },
  { icon: Gift, label: 'همکاری در فروش و کد معرف' },
]

// ستون برند مشترک — فقط دسکتاپ؛ تیتر «سازمان خود را بسازید» با ورود مرحله‌ای
function BrandPanel() {
  return (
    <aside className="gradient-brand relative hidden flex-1 flex-col justify-between overflow-hidden p-10 lg:flex xl:p-14">
      {/* هاله تزئینی ملایم روی گرادیان */}
      <div aria-hidden className="absolute -top-24 -start-24 h-80 w-80 rounded-full bg-white/10 blur-3xl" />

      <div className="relative">
        {/* بلوک برند — لوگو، تیتر گام فعلی و توضیح */}
        <div className="animate-fade-up">
          <div className="glass glow-brand flex h-16 w-16 items-center justify-center rounded-2xl text-3xl font-black text-purple-950 dark:text-white">
            ک
          </div>
          <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-white xl:text-5xl">
            سازمان خود را بسازید
          </h1>
          <p className="mt-4 max-w-md text-base leading-7 text-white/85">
            آخرین قدم ثبت‌نام — سازمانت را بساز و همان لحظه وارد داشبورد شو.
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

// گام ساخت سازمان برای کاربر تازه‌وارد — پلن رایگان خودکار فعال می‌شود
// فیلد اختیاری کد معرف: پس از تایید موتور ضدتقلب، ارجاع ثبت می‌شود
export function CreateOrgScreen({ onDone }: { onDone: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [refCode, setRefCode] = useState('')
  const [loading, setLoading] = useState(false)
  const loadingRef = useRef(false)

  const createOrg = async () => {
    if (loadingRef.current) return // گارد دوارس — Enter و دکمه همزمان
    loadingRef.current = true
    setLoading(true)
    try {
      const result = await api.post<{ orgId: string; referral: { attributed: boolean; reason?: string } | null }>(
        '/api/auth/org',
        { name, ref: refCode.trim() || undefined },
      )
      if (result.referral && !result.referral.attributed) {
        // ثبت‌نام موفق اما ارجاع ردشده — فقط اطلاع‌رسانی می‌شود
        toast.message('سازمان ساخته شد', { description: result.referral.reason })
      } else {
        toast.success('سازمان شما با پلن رایگان ایجاد شد')
      }
      await onDone()
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : 'خطای ارتباط با سرور')
    } finally {
      loadingRef.current = false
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
          <div className="animate-fade-up space-y-5 px-1 py-2 sm:px-6 sm:py-7 lg:rounded-[calc(1.75rem_-_1px)] lg:bg-card/80 lg:px-8 lg:py-9 lg:backdrop-blur-2xl dark:lg:bg-card/70">
            <div className="space-y-1.5">
              <h2 className="flex items-center gap-2 text-xl font-extrabold">
                <Building2 className="h-5 w-5 text-primary" aria-hidden />
                ساخت سازمان شما
              </h2>
              <p className="text-sm leading-6 text-muted-foreground">
                برای شروع فقط نام سازمان را وارد کنید؛ فعال‌سازی آنی و بدون کارت بانکی.
              </p>
            </div>

            {/* پلن رایگان — اطلاع‌رسانی موفقیت با زمردی */}
            <div className="flex items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
              <span className="gradient-emerald flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white">
                <BadgeCheck className="h-5 w-5" aria-hidden />
              </span>
              <p className="text-xs leading-6 text-emerald-800 dark:text-emerald-300">
                پلن رایگان با ۱ کاربر و ۲۰ فاکتور در ماه فعال می‌شود؛ بدون مؤدیان — هر زمان که خواستید ارتقا دهید.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="orgName" className="text-sm font-medium">
                نام سازمان
              </Label>
              <Input
                id="orgName"
                placeholder="مثلاً فروشگاه نمونه پارس"
                className="h-11 rounded-xl"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="refCode" className="flex items-center gap-1.5 text-sm font-medium">
                <Gift className="h-3.5 w-3.5" aria-hidden />
                کد معرف (اختیاری)
              </Label>
              <Input
                id="refCode"
                dir="ltr"
                placeholder="ABCD2345"
                className="h-11 rounded-xl font-mono uppercase tracking-widest"
                value={refCode}
                onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && name.trim().length >= 2 && !loadingRef.current) createOrg()
                }}
              />
              <p className="text-xs leading-6 text-muted-foreground">
                اگر کد معرف دارید وارد کنید؛ پورسانت معرف فقط از اولین شارژ اشتراک پولی شما محاسبه می‌شود.
              </p>
            </div>

            <Button
              size="lg"
              className="h-11 w-full rounded-xl text-base"
              onClick={createOrg}
              disabled={loading || name.trim().length < 2}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  در حال ایجاد...
                </>
              ) : (
                'ایجاد سازمان و ورود به داشبورد'
              )}
            </Button>
          </div>
        </Card>
      </main>
    </div>
  )
}
