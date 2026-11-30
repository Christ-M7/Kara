import { timingSafeEqual } from 'crypto'
import { type NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, readJson } from '@/lib/api'
import { rateLimit } from '@/lib/rate-limit'
import { createSession, requestIsSecure, setAuthCookies, sha256Hex } from '@/lib/auth'
import { withLock } from '@/lib/lock'
import { OTP_MAX_ATTEMPTS, SUPERADMIN_PHONES } from '@/lib/config'
import { normalizePhone } from '@/lib/phone'
import { logAudit, logEvent } from '@/lib/audit'

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { phone, code } = await readJson<{ phone?: string; code?: string }>(req)
    const normalized = normalizePhone(phone)
    if (!normalized) throw new ApiError('شماره موبایل نامعتبر است', 400, 'BAD_PHONE')
    if (!code || !/^\d{6}$/.test(code)) throw new ApiError('کد ۶ رقمی لازم است', 400, 'BAD_CODE')

    const attemptLimit = rateLimit(`verify:${normalized}`, 10, 10 * 60 * 1000)
    if (!attemptLimit.allowed) {
      throw new ApiError('تلاش‌های بیش از حد؛ چند دقیقه بعد دوباره امتحان کنید', 429, 'RATE_LIMIT')
    }

    // یافتن، شمارش تلاش و مصرف کد داخل قفل شماره انجام می‌شود تا دو درخواست
    // هم‌زمان نتوانند یک کد را دوبار مصرف کنند یا سقف تلاش را دور بزنند.
    const otp = await withLock(`otp:${normalized}`, async () => {
      const found = await db.otpCode.findFirst({
        where: { phone: normalized, consumedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      })
      if (!found) throw new ApiError('کد یافت نشد یا منقضی شده است؛ کد جدید درخواست کنید', 400, 'OTP_NOT_FOUND')
      if (found.attempts >= OTP_MAX_ATTEMPTS) {
        throw new ApiError('تعداد تلاش‌ها بیش از حد است؛ کد جدید درخواست کنید', 429, 'OTP_MAX_ATTEMPTS')
      }
      await db.otpCode.update({ where: { id: found.id }, data: { attempts: { increment: 1 } } })

      const a = Buffer.from(sha256Hex(code))
      const b = Buffer.from(found.codeHash)
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        throw new ApiError('کد نادرست است', 400, 'OTP_INVALID')
      }
      await db.otpCode.update({ where: { id: found.id }, data: { consumedAt: new Date() } })
      return found
    })

    // کاربر موجود یا ایجاد کاربر جدید — ابرادمین فقط از فهرست پیکربندی
    let user = await db.user.findUnique({ where: { phone: normalized } })
    let isNewUser = false
    if (!user) {
      user = await db.user.create({
        data: {
          phone: normalized,
          systemRole: SUPERADMIN_PHONES.includes(normalized) ? 'SUPERADMIN' : 'NONE',
        },
      })
      isNewUser = true
    } else {
      if (user.status === 'INVITED') {
        user = await db.user.update({ where: { id: user.id }, data: { status: 'ACTIVE' } })
      }
      if (SUPERADMIN_PHONES.includes(normalized) && user.systemRole === 'NONE') {
        user = await db.user.update({ where: { id: user.id }, data: { systemRole: 'SUPERADMIN' } })
      }
    }

    const { access, refresh } = await createSession(user.id, req.headers.get('user-agent') ?? undefined)
    const membershipCount = await db.orgMember.count({ where: { userId: user.id, status: 'ACTIVE' } })

    await logAudit({
      actorId: user.id,
      action: 'auth.login',
      entity: 'user',
      entityId: user.id,
      after: { isNewUser, phone: user.phone },
    })
    await logEvent(isNewUser ? 'signup' : 'login', null, user.id, {})

    // توکن‌ها در بدنه پاسخ هم برگردانده می‌شوند تا در بسترهای بلاک‌کننده کوکی
    // (iframe کراس‌سایت) کلاینت بتواند با فالبک Bearer نشست را نگه دارد.
    const res = NextResponse.json(
      {
        ok: true,
        data: { isNewUser, hasOrg: membershipCount > 0, name: user.name, accessToken: access, refreshToken: refresh },
      },
      { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } },
    )
    setAuthCookies(res, access, refresh, requestIsSecure(req))
    return res
  })
}
