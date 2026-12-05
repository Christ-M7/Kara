'use client'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatToman } from '@/lib/money'
import { type LucideIcon } from 'lucide-react'
import { Loader2 } from 'lucide-react'

/*
  اجزای مشترک کارا v3.0 — زبان بصری «آرورا»
  پالت وضعیت‌ها با پشتیبانی کامل حالت تاریک:
  سبز زمردی = موفق/پرداخت‌شده · کهربایی = در انتظار · بنفش/فوشیا = صادرشده · گلبهی = ناموفق · خاکستری = پیش‌نویس
*/
const TONE: Record<string, string> = {
  ACTIVE: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  PAID: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  SUCCESS: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  ACCEPTED: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  ANSWERED: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  GRACE: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  PENDING: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  PENDING_APPROVAL: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  OPEN: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  ISSUED: 'bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-400 border-fuchsia-500/30',
  SENT: 'bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-400 border-fuchsia-500/30',
  SUSPENDED: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30',
  FAILED: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30',
  CANCELED: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30',
  DRAFT: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30',
  CLOSED: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30',
  // دلتا ۵.۰ — چک‌ها، هزینه‌ها و برنامه‌های تکراری
  IN_HAND: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  CLEARED: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  BOUNCED: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30',
  QUOTA_EXCEEDED: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  ENDED: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30',
  ERROR: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30',
}

const DOT_TONE: Record<string, string> = {
  ACTIVE: 'bg-emerald-500',
  PAID: 'bg-emerald-500',
  SUCCESS: 'bg-emerald-500',
  ACCEPTED: 'bg-emerald-500',
  ANSWERED: 'bg-emerald-500',
  GRACE: 'bg-amber-500',
  PENDING: 'bg-amber-500',
  PENDING_APPROVAL: 'bg-amber-500',
  OPEN: 'bg-amber-500',
  ISSUED: 'bg-fuchsia-500',
  SENT: 'bg-fuchsia-500',
  SUSPENDED: 'bg-rose-500',
  FAILED: 'bg-rose-500',
  CANCELED: 'bg-rose-500',
  DRAFT: 'bg-zinc-400',
  CLOSED: 'bg-zinc-400',
  IN_HAND: 'bg-amber-500',
  CLEARED: 'bg-emerald-500',
  BOUNCED: 'bg-rose-500',
  QUOTA_EXCEEDED: 'bg-amber-500',
  ENDED: 'bg-zinc-400',
  ERROR: 'bg-rose-500',
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone = TONE[status] ?? 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30'
  const dot = DOT_TONE[status] ?? 'bg-zinc-400'
  return (
    <Badge variant="outline" className={`${tone} gap-1.5 font-medium`}>
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden />
      {label ?? status}
    </Badge>
  )
}

export function Money({ value, className = '' }: { value: number | bigint; className?: string }) {
  return <span className={className}>{formatToman(value)} تومان</span>
}

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
      <div className="flex items-center gap-3">
        <span className="h-9 w-1.5 rounded-full gradient-brand shrink-0" aria-hidden />
        <div>
          <h1 className="text-xl font-extrabold md:text-2xl">{title}</h1>
          {description ? <p className="text-sm text-muted-foreground mt-1">{description}</p> : null}
        </div>
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  )
}

// نشان آیکونی گرادیانی — برای کارت‌های KPI و هدر بخش‌ها
export function GradientIcon({
  icon: Icon,
  tone = 'brand',
  className = '',
}: {
  icon: LucideIcon
  tone?: 'brand' | 'emerald' | 'amber' | 'rose'
  className?: string
}) {
  const map = {
    brand: 'gradient-brand text-white',
    emerald: 'gradient-emerald text-white',
    amber: 'gradient-amber text-white',
    rose: 'gradient-rose text-white',
  } as const
  return (
    <span className={`flex h-9 w-9 items-center justify-center rounded-xl shrink-0 ${map[tone]} shadow-sm ${className}`} aria-hidden>
      <Icon className="h-4.5 w-4.5" />
    </span>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-8 text-center md:p-12 animate-fade-up">
      <div className="rounded-2xl gradient-brand-soft p-3.5">
        <Icon className="h-6 w-6 text-primary" />
      </div>
      <div>
        <p className="font-semibold">{title}</p>
        {description ? <p className="mt-1 text-sm text-muted-foreground max-w-md">{description}</p> : null}
      </div>
      {action}
    </div>
  )
}

export function Loading({ label = 'در حال بارگذاری...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 p-10 text-muted-foreground">
      <Loader2 className="h-5 w-5 animate-spin" />
      <span className="text-sm">{label}</span>
    </div>
  )
}

export function SubmitButton({
  loading,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { loading?: boolean }) {
  return (
    <Button disabled={loading} {...props}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin me-2" /> : null}
      {children}
    </Button>
  )
}
