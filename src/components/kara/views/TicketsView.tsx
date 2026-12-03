'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateTimeFa } from '@/lib/money'
import { TICKET_PRIORITY, TICKET_STATUS } from '@/lib/labels'
import { type TicketDetail, type TicketSummary } from '@/lib/types'
import { LifeBuoy, MessageSquare, Plus, SendHorizonal } from 'lucide-react'
import { EmptyState, Loading, PageHeader, StatusBadge, SubmitButton } from '../bits'

// نشان نرم اولویت تیکت — زیاد گلبهی، عادی کهربایی، کم خاکستری
const PRIORITY_TONE: Record<string, string> = {
  HIGH: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30',
  NORMAL: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  LOW: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30',
}

// تیکت‌ها — دو حالت: سازمانی (کاربر) و ادمین (پشتیبانی)
// دلتا ۳.۰-۱: پشتیبانی باز شدن مستقیم ترد از جستجوی سراسری پالت فرمان
export function TicketsView({
  scope,
  focusTicketId = null,
  onFocusConsumed,
}: {
  scope: 'org' | 'admin'
  focusTicketId?: string | null
  onFocusConsumed?: () => void
}) {
  const [tickets, setTickets] = useState<TicketSummary[] | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [threadId, setThreadId] = useState<string | null>(null)
  const [thread, setThread] = useState<TicketDetail | null>(null)
  const [reply, setReply] = useState('')
  const [sending, setSending] = useState(false)
  const [form, setForm] = useState({ subject: '', body: '', priority: 'NORMAL' })

  const load = useCallback(async () => {
    try {
      const suffix = scope === 'admin' ? '?scope=all' : ''
      const data = await api.get<{ tickets: TicketSummary[] }>(`/api/tickets${suffix}`)
      setTickets(data.tickets)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      setTickets([])
    }
  }, [scope])

  useEffect(() => {
    load()
  }, [load])

  // گارد ترتیب: پاسخ ترد کهنه هرگز جایگزین ترد انتخاب‌شده تازه نمی‌شود
  const threadSeqRef = useRef(0)
  const loadThread = useCallback(async (id: string) => {
    const seq = ++threadSeqRef.current
    try {
      const data = await api.get<{ ticket: TicketDetail }>(`/api/tickets/${id}`)
      if (threadSeqRef.current === seq) setThread(data.ticket)
    } catch (e) {
      if (threadSeqRef.current === seq) {
        toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      }
    }
  }, [])

  // مصرف فوکوس جستجوی سراسری — باز شدن مستقیم ترد تیکت هدف پس از لود فهرست
  const focusHandledRef = useRef(false)
  useEffect(() => {
    if (!focusTicketId || tickets === null || focusHandledRef.current) return
    focusHandledRef.current = true
    setThreadId(focusTicketId)
    void loadThread(focusTicketId)
    onFocusConsumed?.()
  }, [focusTicketId, tickets, loadThread, onFocusConsumed])

  const create = async () => {
    setSending(true)
    try {
      await api.post('/api/tickets', form)
      toast.success('تیکت ثبت شد')
      setNewOpen(false)
      setForm({ subject: '', body: '', priority: 'NORMAL' })
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setSending(false)
    }
  }

  const sendReply = async () => {
    if (!threadId) return
    setSending(true)
    try {
      await api.post(`/api/tickets/${threadId}`, { body: reply })
      setReply('')
      await loadThread(threadId)
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setSending(false)
    }
  }

  const closeTicket = async () => {
    if (!threadId) return
    try {
      await api.patch(`/api/tickets/${threadId}`)
      toast.success('تیکت بسته شد')
      await loadThread(threadId)
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    }
  }

  return (
    <div>
      <div className="aurora" aria-hidden />

      <PageHeader
        title={scope === 'admin' ? 'مدیریت تیکت‌های پشتیبانی' : 'تیکت‌های پشتیبانی'}
        description={scope === 'admin' ? 'صف مدیریت تیکت — پاسخ با SLA' : 'سوالات و مشکلات خود را با تیم پشتیبانی در میان بگذارید'}
      >
        <Button onClick={() => setNewOpen(true)}>
          <LifeBuoy className="me-2 h-4 w-4" />
          تیکت جدید
        </Button>
      </PageHeader>

      {tickets === null ? (
        <Loading />
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={LifeBuoy}
          title="تیکتی ثبت نشده است"
          description="اولین تیکت را ایجاد کنید تا جریان پشتیبانی را آزمایش کنید."
          action={
            <Button onClick={() => setNewOpen(true)}>
              <Plus className="me-2 h-4 w-4" />
              ایجاد تیکت
            </Button>
          }
        />
      ) : (
        <Card className="animate-fade-up">
          <CardContent className="p-0">
            <div className="max-h-96 divide-y overflow-y-auto scroll-slim">
              {tickets.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setThreadId(t.id)
                    setThread(null)
                    loadThread(t.id)
                  }}
                  className="flex w-full items-center justify-between gap-3 p-4 text-start transition hover:bg-muted/40"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{t.subject}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <MessageSquare className="h-3 w-3" aria-hidden />
                        {t._count.messages.toLocaleString('fa-IR')} پیام
                      </span>
                      <span aria-hidden>·</span>
                      <span>{formatDateTimeFa(t.createdAt)}</span>
                      {scope === 'admin' ? (
                        <>
                          <span aria-hidden>·</span>
                          <span dir="ltr">{t.user.phone}</span>
                          {t.org ? <span>· {t.org.name}</span> : null}
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge variant="outline" className={`${PRIORITY_TONE[t.priority] ?? PRIORITY_TONE.LOW} font-medium`}>
                      {TICKET_PRIORITY[t.priority] ?? t.priority}
                    </Badge>
                    <StatusBadge status={t.status} label={TICKET_STATUS[t.status]} />
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>تیکت جدید</DialogTitle>
            <DialogDescription>موضوع و توضیح مشکل را بنویسید.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="tkSubject">موضوع</Label>
              <Input
                id="tkSubject"
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tkBody">توضیحات</Label>
              <Textarea id="tkBody" rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>اولویت</Label>
              <Select value={form.priority} onValueChange={(v) => setForm({ ...form, priority: v })}>
                <SelectTrigger aria-label="اولویت تیکت">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(TICKET_PRIORITY).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewOpen(false)}>
              انصراف
            </Button>
            <SubmitButton onClick={create} loading={sending} disabled={form.subject.trim().length < 3 || form.body.trim().length < 3}>
              ثبت تیکت
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={threadId !== null} onOpenChange={(open) => !open && setThreadId(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto scroll-slim sm:max-w-xl">
          <DialogTitle className="sr-only">گفتگوی تیکت</DialogTitle>
          {thread ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2">
                  {thread.subject}
                  <StatusBadge status={thread.status} label={TICKET_STATUS[thread.status]} />
                </DialogTitle>
                <DialogDescription>
                  اولویت: {TICKET_PRIORITY[thread.priority]} · باز شده توسط {thread.user.phone}
                </DialogDescription>
              </DialogHeader>

              {/* گفتگو — سمت پشتیبانی گرادیانی برند، سمت سازمان مات */}
              <div className="max-h-80 space-y-3 overflow-y-auto scroll-slim rounded-lg border bg-muted/20 p-3">
                {thread.messages.map((m) => (
                  <div key={m.id} className={`flex ${m.authorSide === 'ADMIN' ? 'justify-start' : 'justify-end'}`}>
                    <div
                      className={`max-w-[85%] rounded-2xl p-3 text-sm ${
                        m.authorSide === 'ADMIN' ? 'gradient-brand text-white shadow-md shadow-fuchsia-500/20' : 'bg-muted'
                      }`}
                    >
                      <p className="mb-1 text-xs opacity-80">
                        {m.authorSide === 'ADMIN' ? 'پشتیبانی' : m.author.phone} · {formatDateTimeFa(m.createdAt)}
                      </p>
                      <p className="whitespace-pre-wrap">{m.body}</p>
                    </div>
                  </div>
                ))}
              </div>

              {thread.status !== 'CLOSED' ? (
                <div className="space-y-2">
                  <Textarea
                    rows={2}
                    placeholder="پیام خود را بنویسید..."
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                  <div className="flex justify-between">
                    <Button variant="ghost" onClick={closeTicket}>
                      بستن تیکت
                    </Button>
                    <SubmitButton onClick={sendReply} loading={sending} disabled={!reply.trim()}>
                      <SendHorizonal className="me-2 h-4 w-4" />
                      ارسال پاسخ
                    </SubmitButton>
                  </div>
                </div>
              ) : (
                <p className="text-center text-sm text-muted-foreground">این تیکت بسته شده است.</p>
              )}
            </>
          ) : (
            <Loading label="در حال دریافت گفتگو..." />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
