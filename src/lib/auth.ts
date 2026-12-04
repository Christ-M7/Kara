import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError } from './api'

// JWT سبک HS256 با node:crypto (بدون وابستگی خارجی)
// Access کوتاه‌عمر (۱۵ دقیقه) + Refresh ۳۰ روزه با چرخش و تشخیص استفاده مجدد

const SECRET = process.env.AUTH_SECRET ?? 'kara-mvp-dev-secret-change-in-production'
const ACCESS_TTL_SEC = 15 * 60
const REFRESH_TTL_SEC = 30 * 24 * 60 * 60

export const ACCESS_COOKIE = 'kara_at'
export const REFRESH_COOKIE = 'kara_rt'

type JwtPayload = { sub: string; sid: string; typ: 'access' | 'refresh'; iat: number; exp: number }

function b64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url')
}

function hmac(data: string): string {
  return createHmac('sha256', SECRET).update(data).digest('base64url')
}

export function signJwt(payload: { sub: string; sid: string; typ: 'access' | 'refresh' }, ttlSec: number): string {
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  // jti تصادفی: بدون آن دو توکن در همان ثانیه بایت‌به‌بایت یکسان می‌شدند و
  // تشخیص استفاده مجدد refresh (replay) عملاً در ثانیه اول غیرفعال بود.
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSec, jti: randomBytes(8).toString('hex') }))
  return `${head}.${body}.${hmac(`${head}.${body}`)}`
}

export function verifyJwt(token: string | undefined, typ: 'access' | 'refresh'): JwtPayload | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [head, body, sig] = parts
  const expected = hmac(`${head}.${body}`)
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as JwtPayload
    if (payload.typ !== typ || payload.exp * 1000 < Date.now()) return null
    return payload
  } catch {
    return null
  }
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex')
}

export async function createSession(userId: string, userAgent?: string) {
  const sid = randomBytes(12).toString('hex')
  const refresh = signJwt({ sub: userId, sid, typ: 'refresh' }, REFRESH_TTL_SEC)
  const access = signJwt({ sub: userId, sid, typ: 'access' }, ACCESS_TTL_SEC)
  await db.session.create({
    data: {
      id: sid,
      userId,
      refreshHash: sha256Hex(refresh),
      userAgent: userAgent?.slice(0, 200),
      expiresAt: new Date(Date.now() + REFRESH_TTL_SEC * 1000),
    },
  })
  return { access, refresh }
}

function cookieOptions(maxAge: number, secure: boolean) {
  return {
    httpOnly: true,
    // بستر iframe پیش‌نمایش کراس‌سایت است؛ Lax در آن بلاک می‌شود.
    // روی HTTPS از SameSite=None; Secure استفاده می‌کنیم و در بستر محلی http همان Lax.
    sameSite: (secure ? 'none' : 'lax') as 'none' | 'lax',
    secure,
    path: '/',
    maxAge,
  }
}

// تشخیص HTTPS از هدرهای گیت‌وی (Caddy مقدار X-Forwarded-Proto را ست می‌کند)
export function requestIsSecure(req: NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '')
  return proto.split(',')[0].trim() === 'https'
}

export function setAuthCookies(res: NextResponse, access: string, refresh: string, secure: boolean) {
  res.cookies.set(ACCESS_COOKIE, access, cookieOptions(ACCESS_TTL_SEC, secure))
  res.cookies.set(REFRESH_COOKIE, refresh, cookieOptions(REFRESH_TTL_SEC, secure))
}

export function clearAuthCookies(res: NextResponse, secure = false) {
  res.cookies.set(ACCESS_COOKIE, '', cookieOptions(0, secure))
  res.cookies.set(REFRESH_COOKIE, '', cookieOptions(0, secure))
}

// فالبک Bearer برای بسترهایی که کوکی در آن‌ها بلاک است (iframe کراس‌سایت)
export function getBearerToken(req: NextRequest): string | undefined {
  const header = req.headers.get('authorization')
  if (header?.toLowerCase().startsWith('bearer ')) {
    const value = header.slice(7).trim()
    return value || undefined
  }
  return undefined
}

export type AuthUser = { id: string; phone: string; name: string | null; systemRole: string; status: string; sid?: string }

export async function getAuthUser(req: NextRequest): Promise<AuthUser | null> {
  // اولویت: کوکی httpOnly؛ در بسترهای بلاک‌کننده کوکی، فالبک Bearer.
  // هر دو مسیر مستقل حل می‌شوند: کوکی با امضای معتبر اما کاربر ناموجود
  // (مثلاً پس از ریست دیتابیس) هرگز نباید Bearer زنده‌ی همان درخواست را پوشش دهد.
  const cookieUser = await userFromPayload(verifyJwt(req.cookies.get(ACCESS_COOKIE)?.value, 'access'))
  if (cookieUser) return cookieUser
  return userFromPayload(verifyJwt(getBearerToken(req), 'access'))
}

async function userFromPayload(payload: ReturnType<typeof verifyJwt>): Promise<AuthUser | null> {
  if (!payload) return null
  const user = await db.user.findUnique({ where: { id: payload.sub } })
  if (!user || user.status === 'DELETED') return null
  // ابطال فوری نشست: توکن دسترسی زنده پس از خروج/ابطال نباید معتبر بماند.
  // JWT حاوی sid است؛ با یک lookup کلید اصلی، وضعیت نشست بررسی می‌شود.
  if (payload.sid) {
    const session = await db.session.findUnique({
      where: { id: payload.sid },
      select: { revokedAt: true, expiresAt: true },
    })
    if (!session || session.revokedAt || session.expiresAt.getTime() < Date.now()) return null
  }
  return { id: user.id, phone: user.phone, name: user.name, systemRole: user.systemRole, status: user.status, sid: payload.sid ?? undefined }
}

export async function requireUser(req: NextRequest): Promise<AuthUser> {
  const user = await getAuthUser(req)
  if (!user) throw new ApiError('نشست منقضی یا نامعتبر است', 401, 'TOKEN_EXPIRED')
  return user
}

export function requireSystemRole(user: AuthUser, ...roles: string[]) {
  if (!roles.includes(user.systemRole)) {
    throw new ApiError('دسترسی غیرمجاز است', 403, 'FORBIDDEN')
  }
}

export type OrgContext = {
  user: AuthUser
  member: { id: string; role: string }
  org: { id: string; name: string; status: string }
}

export async function requireOrgContext(
  req: NextRequest,
  ...allowedRoles: string[]
): Promise<OrgContext> {
  const user = await requireUser(req)
  const member = await db.orgMember.findFirst({
    where: { userId: user.id, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    include: { org: true },
  })
  if (!member) throw new ApiError('شما عضو هیچ سازمانی نیستید', 403, 'NO_ORG')
  if (member.org.status === 'SUSPENDED') {
    throw new ApiError('سازمان شما توسط ادمین سامانه تعلیق شده است', 403, 'ORG_SUSPENDED')
  }
  if (allowedRoles.length > 0 && !allowedRoles.includes(member.role)) {
    throw new ApiError('نقش شما مجاز به این عملیات نیست', 403, 'FORBIDDEN')
  }
  return {
    user,
    member: { id: member.id, role: member.role },
    org: { id: member.org.id, name: member.org.name, status: member.org.status },
  }
}

// چرخش Refresh Token با تشخیص استفاده مجدد (دلتا: امنیت نشست)
// توکن refresh از کوکی یا (در بسترهای بلاک‌کننده کوکی) از بدنه درخواست پذیرفته می‌شود
//
// پنجره تحمل: دو زمینه مرورگر هم‌زمان (iframe پیش‌نمایش + تب باز‌شده) ممکن است
// هر دو نسخه‌ی یکسانی از refresh را در اختیار داشته باشند؛ اولی چرخش می‌کند و
// دومی با نسخه‌ی کهنه می‌رسد. ابطال سخت در این حالت نشست هر دو را می‌کُشت.
// راه‌حل: تا ۳ نسل اخیر در ۹۰ ثانیه پذیرفته می‌شوند؛ پس از پنجره،
// استفاده‌مجدد از نسخه‌ی کهنه = حمله واقعی replay = ابطال کل نشست.
const ROTATION_GRACE_MS = 90 * 1000
const ROTATION_GRACE_GENS = 3

function parsePrevHashes(raw: string | null): string[] {
  if (!raw) return []
  try {
    const arr = JSON.parse(raw) as unknown
    return Array.isArray(arr) ? arr.filter((h): h is string => typeof h === 'string') : []
  } catch {
    return []
  }
}

export async function rotateSession(req: NextRequest, bodyRefreshToken?: string) {
  const token = req.cookies.get(REFRESH_COOKIE)?.value ?? bodyRefreshToken
  const payload = verifyJwt(token, 'refresh')
  if (!payload || !token) return null
  const session = await db.session.findUnique({ where: { id: payload.sid } })
  if (!session || session.revokedAt || session.expiresAt.getTime() < Date.now()) return null

  const presentedHash = sha256Hex(token)
  const withinGrace =
    session.rotatedAt !== null && Date.now() - session.rotatedAt.getTime() < ROTATION_GRACE_MS

  if (session.refreshHash !== presentedHash) {
    const staleOk =
      withinGrace && parsePrevHashes(session.prevHashes).includes(presentedHash)
    if (!staleOk) {
      // استفاده مجدد از refresh خارج از پنجره تحمل → ابطال کل نشست
      await db.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } })
      return null
    }
    // نسخه‌ی کهنه در پنجره تحمل: بدون تغییر prevHashes چرخش می‌شود
    // (نسخه‌ی ارائه‌شده از قبل در فهرست نسل‌های اخیر است)
  }

  const user = await db.user.findUnique({ where: { id: payload.sub } })
  if (!user || user.status === 'DELETED') return null
  const newRefresh = signJwt({ sub: user.id, sid: session.id, typ: 'refresh' }, REFRESH_TTL_SEC)
  const newAccess = signJwt({ sub: user.id, sid: session.id, typ: 'access' }, ACCESS_TTL_SEC)

  const prevList = parsePrevHashes(session.prevHashes)
  const nextPrev = [
    presentedHash,
    ...prevList.filter((h) => h !== presentedHash),
  ].slice(0, ROTATION_GRACE_GENS)

  await db.session.update({
    where: { id: session.id },
    data: {
      refreshHash: sha256Hex(newRefresh),
      prevHashes: JSON.stringify(nextPrev),
      rotatedAt: new Date(),
      expiresAt: new Date(Date.now() + REFRESH_TTL_SEC * 1000),
    },
  })
  return { access: newAccess, refresh: newRefresh }
}
