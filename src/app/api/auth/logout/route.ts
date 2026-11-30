import { type NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { handle, jsonOk, readJson } from '@/lib/api'
import { clearAuthCookies, REFRESH_COOKIE, requestIsSecure, verifyJwt } from '@/lib/auth'

type Body = { refreshToken?: string }

export async function POST(req: NextRequest) {
  return handle(async () => {
    let body: Body = {}
    try {
      body = await readJson<Body>(req)
    } catch {
      body = {}
    }
    // ابطال نشست: از کوکی یا از بدنه (فالبک Bearer در بستر iframe)
    const token = req.cookies.get(REFRESH_COOKIE)?.value ?? body.refreshToken
    const payload = verifyJwt(token, 'refresh')
    if (payload) {
      await db.session
        .update({ where: { id: payload.sid }, data: { revokedAt: new Date() } })
        .catch(() => undefined)
    }
    const res = NextResponse.json(
      { ok: true, data: { ok: true } },
      { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } },
    )
    clearAuthCookies(res, requestIsSecure(req))
    return res
  })
}
