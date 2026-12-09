'use client'

/*
  اتاق تصمیم هوشمند کارا (نسخه ۱۱.۰) — کاکپیت اقدام‌های اولویت‌بندی‌شده
  موتور محض buildAdvisor در src/lib/advisor.ts داده چارت‌ها + هدف + امتیاز سلامت
  داده را به حداکثر ۶ کارت اقدام با نمره ۰..۱۰۰، لحن و دکمه ناوبری تبدیل می‌کند.
  امتیاز سلامت داده در اولین سوار شدن بی‌صدا از /api/reports/quality خوانده می‌شود —
  نبودش اتاق تصمیم را نمی‌شکند؛ فقط قاعده مربوطه حذف می‌شود.
*/

import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import {
  ArrowDownRight,
  BellRing,
  Clock3,
  Hourglass,
  Percent,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { api } from '@/lib/client/api'
import { buildAdvisor, monthElapsedPct } from '@/lib/advisor'
import type { AdvisorAction, ChartsResponse } from '@/lib/types'
import { faNum } from '../charts/kit'

// پالت لحن‌ها — هم‌خوان با کیت بصری برند
const TONE: Record<AdvisorAction['tone'], { ring: string; chip: string; label: string }> = {
  critical: { ring: 'text-rose-500', chip: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400', label: 'بحرانی' },
  warning: { ring: 'text-amber-500', chip: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400', label: 'هشدار' },
  info: { ring: 'text-fuchsia-500', chip: 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-400', label: 'توجه' },
  positive: { ring: 'text-emerald-500', chip: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', label: 'سبز' },
}

const ACTION_ICONS: Record<string, LucideIcon> = {
  overdue_chase: BellRing,
  profit_negative: TrendingDown,
  aging_danger: Hourglass,
  collection_low: Percent,
  margin_thin: Percent,
  slow_pay: Clock3,
  funnel_drafts: Send,
  goal_pace: Target,
  data_quality: ShieldCheck,
  monthly_drop: TrendingDown,
  paid_drop_30: ArrowDownRight,
  wallet_low: Wallet,
  all_green: Sparkles,
}

// حلقه نمره اولویت — SVG با دوران ۹۰ درجه برای شروع از بالا
function ScoreRing({ score, tone }: { score: number; tone: AdvisorAction['tone'] }) {
  const r = 12
  const c = 2 * Math.PI * r
  const clamped = Math.min(100, Math.max(0, score))
  const filled = (clamped / 100) * c
  return (
    <div className="relative grid h-10 w-10 shrink-0 place-items-center" aria-label={`اولویت ${faNum(clamped)} از ۱۰۰`}>
      <svg className="absolute inset-0 -rotate-90" width="40" height="40" viewBox="0 0 40 40" aria-hidden>
        <circle cx="20" cy="20" r={r} fill="none" stroke="var(--muted)" strokeWidth="3" />
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeDasharray={`${filled} ${c - filled}`}
          strokeLinecap="round"
          className={TONE[tone].ring}
        />
      </svg>
      <span className="text-[10px] font-extrabold tabular-nums">{faNum(clamped)}</span>
    </div>
  )
}

export function AdvisorPanel({
  charts,
  goal,
  onNavigate,
}: {
  charts: ChartsResponse
  goal: number | null
  onNavigate: (view: string) => void
}) {
  const [qualityScore, setQualityScore] = useState<number | null>(null)

  // امتیاز سلامت داده — بی‌صدا؛ نبودش فقط قاعده مربوطه را حذف می‌کند
  useEffect(() => {
    let cancelled = false
    api
      .get<{ report: { score: number } }>('/api/reports/quality')
      .then((d) => {
        if (!cancelled) setQualityScore(typeof d.report?.score === 'number' ? d.report.score : null)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const actions = useMemo(() => {
    const { elapsedPct } = monthElapsedPct(new Date())
    return buildAdvisor({
      kpis: charts.kpis,
      aging: charts.aging,
      funnel: charts.funnel,
      signals: charts.signals,
      monthly12: charts.monthly12,
      waterfall: charts.waterfall,
      qualityScore,
      goal,
      monthElapsedPct: elapsedPct,
    })
  }, [charts, goal, qualityScore])

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {actions.map((a, i) => {
          const Icon = ACTION_ICONS[a.id] ?? Target
          const tone = TONE[a.tone]
          return (
            <div
              key={a.id}
              className="flex items-start gap-3 rounded-xl border bg-card p-3 transition-shadow hover:shadow-sm"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <ScoreRing score={a.score} tone={a.tone} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Icon className={`h-4 w-4 shrink-0 ${tone.ring}`} aria-hidden />
                  <p className="text-sm font-bold leading-5">{a.title}</p>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${tone.chip}`}>{tone.label}</span>
                </div>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{a.detail}</p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1.5 h-7 px-2 text-[11px] font-bold"
                  onClick={() => {
                    toast.info(`${a.cta}: ${a.title}`)
                    onNavigate(a.view)
                  }}
                  aria-label={`${a.cta} — ${a.title}`}
                >
                  {a.cta}
                </Button>
              </div>
            </div>
          )
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">
        اولویت‌ها با موتور قطعی روی داده زنده سازمان محاسبه می‌شوند — نمره بالاتر یعنی اقدام فوری‌تر.
      </p>
    </div>
  )
}
