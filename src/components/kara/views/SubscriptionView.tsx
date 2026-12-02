'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateFa, formatToman } from '@/lib/money'
import { SUB_STATUS, featureLabel, featureValueLabel } from '@/lib/labels'
import { type Me, type PlanRow } from '@/lib/types'
import { ArrowUpCircle, BadgeCheck, Check } from 'lucide-react'
import { GradientIcon, Loading, PageHeader, StatusBadge, SubmitButton } from '../bits'

const UPGRADE_ROLES = ['OWNER', 'ADMIN']

// پلن پیشنهادی — صرفاً انتخاب لایه نمایش برای نشان «پیشنهادی» و استایل گرادیانی
const RECOMMENDED_PLAN_CODE = 'pro'

// اشتراک: وضعیت جاری + فهرست پلن‌ها با ارتقا از کیف پول
export function SubscriptionView({
  me,
  onRefreshMe,
  onNavigate,
}: {
  me: Me
  onRefreshMe: () => Promise<void>
  onNavigate: (key: string) => void
}) {
  const [plans, setPlans] = useState<PlanRow[] | null>(null)
  const [upgrading, setUpgrading] = useState<string | null>(null)
  const sub = me.org?.subscription ?? null
  const canUpgrade = UPGRADE_ROLES.includes(me.org?.role ?? '')

  const load = useCallback(async () => {
    try {
      const data = await api.get<{ plans: PlanRow[] }>('/api/subscriptions')
      setPlans(data.plans)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      setPlans([])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const upgrade = async (plan: PlanRow) => {
    setUpgrading(plan.versionId)
    try {
      await api.post('/api/subscriptions/upgrade', { planVersionId: plan.versionId })
      toast.success(`پلن «${plan.name}» فعال شد`)
      await load()
      await onRefreshMe()
    } catch (e) {
      const msg = e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور'
      toast.error(msg)
      if (e instanceof ApiClientError && e.code === 'WALLET_INSUFFICIENT') {
        toast.info('ابتدا کیف پول را شارژ کنید')
      }
    } finally {
      setUpgrading(null)
    }
  }

  const featureEntries = (p: PlanRow): [string, string][] => Object.entries(p.features ?? {})

  return (
    <div>
      {/* صحنه آرورا — هاله پس‌زمینه مختص این نما */}
      <div className="aurora" aria-hidden />

      <PageHeader title="اشتراک" description="پلن جاری، وضعیت دوره و ارتقا — کسر هزینه از کیف پول سازمان انجام می‌شود" />

      {/* کارت پلن فعلی — حاشیه گرادیانی برند */}
      {sub ? (
        <Card className="mb-6 gradient-border animate-fade-up">
          <CardHeader className="pb-3">
            <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
              <span className="flex items-center gap-2.5">
                <GradientIcon icon={BadgeCheck} tone="brand" />
                پلن فعلی: {sub.planName}
              </span>
              <StatusBadge status={sub.status} label={SUB_STATUS[sub.status]} />
            </CardTitle>
            <CardDescription>
              {formatToman(sub.price)} تومان در ماه · پایان دوره: {formatDateFa(sub.periodEnd)}
              {sub.status === 'GRACE' && sub.graceEnd ? ` · پایان مهلت: ${formatDateFa(sub.graceEnd)}` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {Object.entries(sub.features).map(([k, v]) => (
                <span key={k} className="rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
                  {featureValueLabel(k, v)}
                </span>
              ))}
            </div>
            {sub.status === 'GRACE' ? (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">
                اشتراک در دوره مهلت است. برای جلوگیری از تعلیق سرویس، کیف پول را شارژ کنید؛ تمدید خودکار در اجرای بعدی dunning انجام می‌شود.
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <Card className="mb-6 border-rose-200 dark:border-rose-500/30 animate-fade-up">
          <CardContent className="p-4 text-sm text-rose-700 dark:text-rose-400">
            اشتراک فعالی یافت نشد — برای ادامه کار، یکی از پلن‌ها را فعال کنید.
          </CardContent>
        </Card>
      )}

      {plans === null ? (
        <Loading />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {plans.map((p) => {
            const isCurrent = sub?.planCode === p.code
            const isRecommended = !isCurrent && p.code === RECOMMENDED_PLAN_CODE
            // کارت پلن فعلی/پیشنهادی روی گرادیان برند با متن سفید نمایش داده می‌شود
            const onGradient = isCurrent || isRecommended
            return (
              <Card
                key={p.versionId}
                className={`${onGradient ? 'gradient-brand border-0 text-white glow-brand' : ''} card-hover animate-fade-up`}
              >
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center justify-between text-base">
                    {p.name}
                    {isCurrent ? <Badge className="border-white/40 bg-white/20 text-white">فعلی</Badge> : null}
                    {isRecommended ? <Badge className="border-white/40 bg-white/20 text-white">پیشنهادی</Badge> : null}
                  </CardTitle>
                  <CardDescription className={onGradient ? 'text-white/80' : ''}>
                    {p.price === 0 ? 'رایگان' : `${formatToman(p.price)} تومان / ماه`}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <ul className="space-y-1.5 text-sm">
                    {featureEntries(p).map(([k, v]) => (
                      <li key={k} className={`flex items-start gap-2 ${onGradient ? 'text-white/95' : ''}`}>
                        {/* تیک زمردی ویژگی‌ها — روی گرادیان با ته‌رنگ روشن‌تر */}
                        <Check
                          className={`mt-0.5 h-4 w-4 shrink-0 ${onGradient ? 'text-emerald-200' : 'text-emerald-600 dark:text-emerald-400'}`}
                          aria-hidden
                        />
                        {featureLabel(k, v)}
                      </li>
                    ))}
                  </ul>
                  {canUpgrade && !isCurrent ? (
                    <SubmitButton
                      /* bg-none! با پسوند ! مهم است تا از gradient-brand (کلاس سفارشی) قوی‌تر شود */
                      className={onGradient ? 'w-full bg-none! bg-white text-primary shadow-none hover:bg-white/90' : 'w-full'}
                      loading={upgrading === p.versionId}
                      onClick={() => upgrade(p)}
                    >
                      <ArrowUpCircle className="me-2 h-4 w-4" />
                      {p.price === 0 ? 'سوییچ به این پلن' : 'ارتقا با کیف پول'}
                    </SubmitButton>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <p className="mt-6 text-xs text-muted-foreground">
        چرخه تمدید: در پایان دوره، مبلغ از کیف پول کسر می‌شود؛ در کمبود موجودی، ۷ روز مهلت (GRACE) و سپس تعلیق — اجرای dunning از پنل ادمین یا cron.
        {' '}
        <button className="font-medium text-primary underline underline-offset-4" onClick={() => onNavigate('wallet')}>
          شارژ کیف پول
        </button>
      </p>
    </div>
  )
}
