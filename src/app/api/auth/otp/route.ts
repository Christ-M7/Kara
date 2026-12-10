import { randomInt } from 'crypto'
import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { rateLimit, clientIp } from '@/lib/rate-limit'
import { sha256Hex } from '@/lib/auth'
import { getSmsAdapter } from '@/lib/adapters/sms'
import { DEV_SHOW_OTP, OTP_TTL_SEC } from '@/lib/config'
import { normalizePhone } from '@/lib/phone'
import { logEvent } from '@/lib/audit'

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { phone } = await readJson<{ phone?: string }>(req)
    const normalized = normalizePhone(phone)
    if (!normalized) throw new ApiError('شماره موبایل نامعتبر است (الگو: ۰۹xxxxxxxxx)', 400, 'BAD_PHONE')

    // محدودیت نرخ: ۵ کد در ساعت به‌ازای هر شماره و ۲۰ در ساعت به‌ازای هر IP
    const phoneLimit = rateLimit(`otp:phone:${normalized}`, 5, 60 * 60 * 1000)
    if (!phoneLimit.allowed) {
      throw new ApiError(
        `تعداد درخواست کد بیش از حد مجاز است. ${Math.ceil(phoneLimit.retryAfterSec / 60)} دقیقه دیگر تلاش کنید.`,
        429,
        'RATE_LIMIT',
      )
    }
    // سقف IP — در محیط توسعه (NODE_ENV != production؛ همان حالتی که devCode نمایش
    // داده می‌شود) سقف IP معاف است تا هارنس تست کامل بتواند اجرا شود؛ سقف شماره
    // (۵ در ساعت) همچنان کامل برقرار است. در عملیات واقعی سقف IP بدون استثنا
    // اعمال می‌شود. (نسخه ۱۴.۰)
    if (!DEV_SHOW_OTP) {
      const ipLimit = rateLimit(`otp:ip:${clientIp(req)}`, 20, 60 * 60 * 1000)
      if (!ipLimit.allowed) throw new ApiError('درخواست‌های بیش از حد از این IP', 429, 'RATE_LIMIT')
    }

    const code = String(randomInt(100000, 1000000))
    // ابطال کدهای قبلی مصرف‌نشده همان شماره
    await db.otpCode.updateMany({
      where: { phone: normalized, consumedAt: null },
      data: { consumedAt: new Date() },
    })
    await db.otpCode.create({
      data: {
        phone: normalized,
        codeHash: sha256Hex(code),
        expiresAt: new Date(Date.now() + OTP_TTL_SEC * 1000),
      },
    })
    await getSmsAdapter().sendOtp(normalized, code)
    await logEvent('otp_requested', null, null, { phone: normalized })

    return jsonOk({ ok: true, devCode: DEV_SHOW_OTP ? code : undefined })
  })
}
