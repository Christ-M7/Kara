'use client'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatToman } from '@/lib/money'
import { type LucideIcon } from 'lucide-react'
import { Loader2 } from 'lucide-react'

// رنگ‌های وضعیت — سبز/کهربایی/قرمز/بنفش/خاکستری (بدون آبی و نیلی)
const TONE: Record<string, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  PAID: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  SUCCESS: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  ACCEPTED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  ANSWERED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  GRACE: 'bg-amber-100 text-amber-800 border-amber-200',
  PENDING: 'bg-amber-100 text-amber-800 border-amber-200',
  PENDING_APPROVAL: 'bg-amber-100 text-amber-800 border-amber-200',
  OPEN: 'bg-amber-100 text-amber-800 border-amber-200',
  ISSUED: 'bg-violet-100 text-violet-800 border-violet-200',
  SENT: 'bg-violet-100 text-violet-800 border-violet-200',
  SUSPENDED: 'bg-red-100 text-red-800 border-red-200',
  FAILED: 'bg-red-100 text-red-800 border-red-200',
  CANCELED: 'bg-red-100 text-red-800 border-red-200',
  DRAFT: 'bg-zinc-100 text-zinc-700 border-zinc-200',
  CLOSED: 'bg-zinc-100 text-zinc-700 border-zinc-200',
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return (
    <Badge variant="outline" className={TONE[status] ?? 'bg-zinc-100 text-zinc-700 border-zinc-200'}>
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
      <div>
        <h1 className="text-xl font-bold md:text-2xl">{title}</h1>
        {description ? <p className="text-sm text-muted-foreground mt-1">{description}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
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
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-8 text-center md:p-12">
      <div className="rounded-full bg-muted p-3">
        <Icon className="h-6 w-6 text-muted-foreground" />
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
