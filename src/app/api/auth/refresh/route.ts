import { type NextRequest, NextResponse } from 'next/server'
import { handle, jsonErr, readJson } from '@/lib/api'
import { clearAuthCookies, requestIsSecure, rotateSession, setAuthCookies } from '@/lib/auth'

type Body = { refreshToken?: string }

// چرخش Refresh Token — کلاینت در دریافت 401/TOKEN_EXPIRED اینجا را صدا می‌زند.
// توکن از کوکی یا (در بسترهای بلاک‌کننده کوکی مانند iframe کراس‌سایت) از بدنه پذیرفته می‌شود
// و توکن‌های جدید هم در بدنه پاسخ برمی‌گردند تا کلاینت آن‌ها را ذخیره کند.
export async function POST(req: NextRequest) {
  return handle(async () => {
    let body: Body = {}
    try {
      body = await readJson<Body>(req)
    } catch {
      body = {}
    }
    const rotated = await rotateSession(req, body.refreshToken)
    if (!rotated) {
      const res = jsonErr('نشست نامعتبر است؛ دوباره وارد شوید', 401, 'REFRESH_INVALID')
      clearAuthCookies(res, requestIsSecure(req))
      return res
    }
    const res = NextResponse.json(
      { ok: true, data: { ok: true, accessToken: rotated.access, refreshToken: rotated.refresh } },
      { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } },
    )
    setAuthCookies(res, rotated.access, rotated.refresh, requestIsSecure(req))
    return res
  })
}
