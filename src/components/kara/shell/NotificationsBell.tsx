'use client'

/*
  زنگ اعلان‌ها — polling هر ۳۰ ثانیه، شمارش خوانده‌نشده، علامت‌گذاری خواندن
  بهبود بصری آرورا: نشان شمارنده با گرادیان گلبهی، پنل شیشه‌ای (glass) و آیکون رنگی برای هر نوع اعلان
  منطق و امضای کامپوننت بدون تغییر حفظ شده است.
*/

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Bell,
  Clock,
  Gift,
  LifeBuoy,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { api } from '@/lib/client/api'

export type NotificationItem = {
  id: string
  kind: string
  title: string
  body: string
  readAt: string | null
  createdAt: string
}

const KIND_LABELS: Record<string, string> = {
  TOPUP_SUCCESS: 'شارژ کیف پول',
  SUB_GRACE: 'دوره مهلت',
  SUB_SUSPENDED: 'تعلیق اشتراک',
  SUB_RENEWED: 'تمدید اشتراک',
  TICKET_REPLY: 'تیکت',
  COMMISSION_APPROVED: 'پورسانت',
  TRANSFER_APPROVED: 'حواله بانکی',
  WELCOME: 'خوش‌آمدگویی',
  RECURRENCE_QUOTA: 'سقف پلن فاکتور تکراری',
  RECURRENCE_ERROR: 'خطای فاکتور تکراری',
  SMART_ALERT: 'هشدار هوشمند',
}

// نقشه آیکون و رنگ هر نوع اعلان — پالت آرورا (زمردی=پول، کهربایی=هشدار، گلبهی=خطر، برند=اطلاع)
const KIND_TONE: Record<string, { icon: LucideIcon; tone: string }> = {
  TOPUP_SUCCESS: { icon: Wallet, tone: 'gradient-emerald text-white' },
  SUB_GRACE: { icon: Clock, tone: 'gradient-amber text-white' },
  SUB_SUSPENDED: { icon: ShieldAlert, tone: 'gradient-rose text-white' },
  SUB_RENEWED: { icon: RefreshCw, tone: 'gradient-emerald text-white' },
  TICKET_REPLY: { icon: LifeBuoy, tone: 'gradient-brand text-white' },
  COMMISSION_APPROVED: { icon: Gift, tone: 'gradient-emerald text-white' },
  TRANSFER_APPROVED: { icon: ArrowLeftRight, tone: 'gradient-emerald text-white' },
  WELCOME: { icon: Sparkles, tone: 'gradient-brand text-white' },
  SMART_ALERT: { icon: Sparkles, tone: 'gradient-amber text-white' },
}

// حالت پیش‌فرض برای انواع ناشناخته
const FALLBACK_TONE: { icon: LucideIcon; tone: string } = { icon: Bell, tone: 'bg-muted text-muted-foreground' }

export function NotificationsBell() {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<NotificationItem[]>([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(false)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await api.get<{ unread: number; items: NotificationItem[] }>('/api/notifications?limit=20')
      setUnread(data.unread)
      setItems(data.items)
    } catch {
      // در خطای شبکه زنگ را بی‌صدا نگه می‌داریم (polling بعدی تلاش می‌کند)
    }
  }, [])

  useEffect(() => {
    // بارگذاری اولیه و دوره‌ای هر دو در callback زمان‌بندی‌شده انجام می‌شود
    // (نه sync در بدنه افکت) تا از رندر آبشاری جلوگیری شود
    const initial = setTimeout(load, 0)
    timerRef.current = setInterval(load, 30_000)
    return () => {
      clearTimeout(initial)
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [load])

  const toggleOpen = async (next: boolean) => {
    setOpen(next)
    if (next) {
      setLoading(true)
      await load()
      setLoading(false)
    }
  }

  const markAll = async () => {
    try {
      await api.post('/api/notifications/read', {})
      await load()
    } catch {
      // بی‌صدا
    }
  }

  return (
    <Popover open={open} onOpenChange={toggleOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`اعلان‌ها${unread > 0 ? ` (${unread} خوانده‌نشده)` : ''}`}>
          <Bell className="h-4 w-4" />
          {unread > 0 ? (
            /* نشان شمارنده با گرادیان گلبهی (رنگ خطر/فوریت در پالت آرورا) */
            <span className="absolute -top-0.5 -start-0.5 flex h-4 min-w-4 items-center justify-center rounded-full gradient-rose px-1 text-[10px] font-bold text-white">
              {unread > 9 ? '۹+' : unread.toLocaleString('fa-IR')}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      {/* پنل شیشه‌ای اعلان‌ها */}
      <PopoverContent align="end" className="w-80 p-0 glass">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="flex items-center gap-2">
            <span className="h-4 w-1 rounded-full gradient-brand" aria-hidden />
            <p className="text-sm font-semibold">اعلان‌ها</p>
          </span>
          {items.some((i) => !i.readAt) ? (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={markAll}>
              علامت‌گذاری همه به‌عنوان خوانده‌شده
            </Button>
          ) : null}
        </div>
        <ScrollArea className="max-h-96 overflow-y-auto scroll-slim">
          {loading ? (
            <p className="p-4 text-center text-sm text-muted-foreground">در حال بارگذاری...</p>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-6 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl gradient-brand-soft" aria-hidden>
                <Bell className="h-4 w-4 text-primary" />
              </span>
              <p className="text-sm text-muted-foreground">اعلانی وجود ندارد</p>
            </div>
          ) : (
            <ul className="divide-y">
              {items.map((n) => {
                const tone = KIND_TONE[n.kind] ?? FALLBACK_TONE
                const Icon = tone.icon
                return (
                  <li key={n.id} className={`flex gap-2.5 px-3 py-2.5 ${n.readAt ? '' : 'bg-muted/50'}`}>
                    {/* آیکون رنگی بر اساس نوع اعلان */}
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone.tone}`} aria-hidden>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-medium leading-5">{n.title}</p>
                        <span className="shrink-0 rounded-md border border-zinc-500/30 bg-zinc-500/10 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:text-zinc-400">
                          {KIND_LABELS[n.kind] ?? n.kind}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{n.body}</p>
                      <p className="mt-1 text-[10px] text-muted-foreground/70">
                        {new Date(n.createdAt).toLocaleString('fa-IR')}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}
