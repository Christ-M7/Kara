import { type NextRequest } from 'next/server'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { computeMetrics, generateInsights, heuristicInsights, type InsightItem } from '@/lib/insights'

// rate limit سبک ماژول‌سطحی: فاصله حداقلی بین POSTهای هر سازمان
// (در نسخه عملیاتی: کلید Redis با TTL — همین قرارداد)
const lastPostAt = new Map<string, number>()
const POST_MIN_GAP_MS = 15_000

// ساخت بینش‌ها: اول تلاش با مدل زبانی، در هر خطا فالبک قواعد آفلاین
async function buildInsights(orgId: string): Promise<{ insights: InsightItem[]; source: 'ai' | 'heuristic' }> {
  const metrics = await computeMetrics(orgId)
  try {
    const insights = await generateInsights(metrics)
    return { insights, source: 'ai' }
  } catch (error) {
    console.error('[insights] AI generation failed — fallback to heuristic:', error)
    return { insights: heuristicInsights(metrics), source: 'heuristic' }
  }
}

// GET هم مثل POST تحلیل می‌سازد — فرانت در لود اول GET می‌زند
export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const { insights, source } = await buildInsights(org.id)
    return jsonOk({ insights, source })
  })
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)

    // حداقل فاصله ۱۵ ثانیه بین «تحلیل مجدد»ها — زودتر از آن پاسخ 429
    const last = lastPostAt.get(org.id) ?? 0
    if (Date.now() - last < POST_MIN_GAP_MS) {
      throw new ApiError('چند لحظه بعد دوباره تلاش کنید', 429, 'RATE_LIMITED')
    }
    lastPostAt.set(org.id, Date.now())

    const { insights, source } = await buildInsights(org.id)
    return jsonOk({ insights, source })
  })
}
