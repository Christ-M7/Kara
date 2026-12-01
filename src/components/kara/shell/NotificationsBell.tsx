'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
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
}

// زنگ اعلان‌ها — polling هر ۳۰ ثانیه، شمارش خوانده‌نشده، علامت‌گذاری خواندن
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
            <span className="absolute -top-0.5 -start-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
              {unread > 9 ? '۹+' : unread.toLocaleString('fa-IR')}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-semibold">اعلان‌ها</p>
          {items.some((i) => !i.readAt) ? (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={markAll}>
              علامت‌گذاری همه به‌عنوان خوانده‌شده
            </Button>
          ) : null}
        </div>
        <ScrollArea className="max-h-96 overflow-y-auto">
          {loading ? (
            <p className="p-4 text-center text-sm text-muted-foreground">در حال بارگذاری...</p>
          ) : items.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">اعلانی وجود ندارد</p>
          ) : (
            <ul className="divide-y">
              {items.map((n) => (
                <li key={n.id} className={`px-3 py-2.5 ${n.readAt ? '' : 'bg-muted/50'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium leading-5">{n.title}</p>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {KIND_LABELS[n.kind] ?? n.kind}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{n.body}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground/70">
                    {new Date(n.createdAt).toLocaleString('fa-IR')}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}
