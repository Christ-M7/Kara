'use client'

/*
  دستیار مکالمه‌ای کارا (دلتا ۵.۰-۶) — دکمه شناور + پنجره گفت‌وگو
  پاسخ بر پایه داده واقعی سازمان؛ در خطای مدل، پاسخ قطعی آفلاین (منبع در پاسخ مشخص می‌شود).
*/

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api, ApiClientError } from '@/lib/client/api'
import { type AssistantChatResponse } from '@/lib/types'
import { Bot, Send, Sparkles, X } from 'lucide-react'
import { GradientIcon } from '../bits'

type Turn = { role: 'user' | 'assistant'; content: string; source?: 'ai' | 'heuristic' }

const QUICK_PROMPTS = [
  'وضعیت معوق‌ها چطور است؟',
  'سود و زیان این ماه چقدر است؟',
  'چک‌های نزدیک را بگو',
  'وضعیت پلن و کیف پول',
]

export function AssistantChat() {
  const [open, setOpen] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [turns, open])

  const send = async (text: string) => {
    const content = text.trim()
    if (!content || sending) return
    const userTurn: Turn = { role: 'user', content }
    const nextTurns = [...turns, userTurn]
    setTurns(nextTurns)
    setInput('')
    setSending(true)
    try {
      const res = await api.post<AssistantChatResponse>('/api/assistant/chat', {
        messages: nextTurns.map((t) => ({ role: t.role, content: t.content })),
      })
      setTurns((prev) => [...prev, { role: 'assistant', content: res.reply, source: res.source }])
    } catch (e) {
      const msg = e instanceof ApiClientError ? e.message : 'خطای ارتباط با دستیار'
      toast.error(msg)
      setTurns((prev) => [...prev, { role: 'assistant', content: 'در این لحظه نمی‌توانم پاسخ بدهم؛ کمی بعد دوباره تلاش کنید.', source: 'heuristic' }])
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      {/* دکمه شناور — گوشه پایین چپ (RTL) با فاصله امن فوتر */}
      <Button
        onClick={() => setOpen(true)}
        size="icon"
        className="fixed bottom-20 z-50 h-12 w-12 rounded-full gradient-brand text-white shadow-lg shadow-fuchsia-500/30 glow-brand end-4"
        aria-label="باز کردن دستیار هوشمند"
      >
        <Sparkles className="h-5 w-5" />
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[80vh] flex-col gap-3 overflow-hidden sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <GradientIcon icon={Bot} tone="brand" />
              دستیار مالی کارا
            </DialogTitle>
            <DialogDescription>بر پایه داده واقعی سازمان شما پاسخ می‌دهد — درآمد، معوق‌ها، هزینه‌ها، چک‌ها و پلن</DialogDescription>
          </DialogHeader>

          {/* پیام‌ها */}
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto scroll-slim rounded-xl border p-3">
            {turns.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <div className="rounded-2xl gradient-brand-soft p-3.5">
                  <Sparkles className="h-6 w-6 text-primary" />
                </div>
                <p className="text-sm font-semibold">سلام! درباره وضعیت کسب‌وکارتان بپرسید</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {QUICK_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => send(p)}
                      className="rounded-full border bg-muted/50 px-3 py-1.5 text-xs transition-colors hover:bg-muted"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turns.map((t, i) => (
                <div key={i} className={`flex ${t.role === 'user' ? 'justify-start' : 'justify-end'}`}>
                  <div
                    className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-6 ${
                      t.role === 'user'
                        ? 'rounded-br-sm bg-primary text-primary-foreground'
                        : 'rounded-bl-sm border bg-muted/60'
                    }`}
                  >
                    {t.content}
                    {t.role === 'assistant' && t.source === 'heuristic' ? (
                      <span className="mt-1 block text-[10px] text-muted-foreground">(پاسخ آفلاین بر پایه قواعد)</span>
                    ) : null}
                  </div>
                </div>
              ))
            )}
            {sending ? (
              <div className="flex justify-end">
                <div className="rounded-2xl rounded-bl-sm border bg-muted/60 px-3.5 py-2.5 text-sm text-muted-foreground">
                  در حال بررسی داده‌ها...
                </div>
              </div>
            ) : null}
          </div>

          {/* ورودی */}
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              send(input)
            }}
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="سوال خود را بنویسید..."
              maxLength={1000}
              aria-label="پیام به دستیار"
            />
            <Button type="submit" size="icon" disabled={sending || !input.trim()} aria-label="ارسال پیام">
              {sending ? <X className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
