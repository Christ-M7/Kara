import { type NextRequest } from 'next/server'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { rateLimit, clientIp } from '@/lib/rate-limit'
import { computeAssistantContext, generateChatReply, heuristicReply, type ChatTurn } from '@/lib/assistant'

/*
  دستیار مکالمه‌ای سازمان — دلتا ۵.۰-۶
  POST /api/assistant/chat { messages: [{role, content}] }
  سقف زمانی مدل ۱۵ ثانیه؛ در هر خطا پاسخ قطعی فارسی (heuristic) — endpoint هرگز 5xx نمی‌دهد.
  کنترل نرخ: ۱۵ پیام در دقیقه برای هر کاربر.
*/

const USER_MSG_LIMIT = 15
const USER_MSG_WINDOW_MS = 60_000
const MAX_HISTORY = 20

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req)

    const rl = rateLimit(`chat:${user.id}:${clientIp(req)}`, USER_MSG_LIMIT, USER_MSG_WINDOW_MS)
    if (!rl.allowed) {
      throw new ApiError('تعداد پیام‌ها زیاد است؛ چند لحظه بعد تلاش کنید', 429, 'RATE_LIMITED')
    }

    const body = await readJson<{ messages?: ChatTurn[] }>(req)
    const history = Array.isArray(body.messages) ? body.messages : []

    // اعتبارسنجی تاریخچه — فقط نقش‌های مجاز، محدودیت طول و تعداد
    const clean = history
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim().length > 0)
      .slice(-MAX_HISTORY)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }))
    const lastUser = [...clean].reverse().find((m) => m.role === 'user')
    if (!lastUser) throw new ApiError('پیام کاربر یافت نشد', 400, 'NO_USER_MESSAGE')

    const ctx = await computeAssistantContext(org.id)
    try {
      const reply = await generateChatReply(ctx, clean)
      return jsonOk({ reply, source: 'ai' as const })
    } catch (error) {
      console.error('[assistant] AI chat failed — fallback to heuristic:', error)
      return jsonOk({ reply: heuristicReply(ctx, lastUser.content), source: 'heuristic' as const })
    }
  })
}
