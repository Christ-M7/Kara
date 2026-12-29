import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError } from './api'
import { markOrgMutation } from './request-scope'
import { rateLimit, clientIp } from './rate-limit'
import { resolveApiKey, API_KEY_PREFIX_TOKEN } from './apikeys'

// JWT سبک HS256 با node:crypto (بدون وابستگی خارجی)
// Access کوتاه‌عمر (۱۵ دقیقه) + Refresh ۳۰ روزه با چرخش و تشخیص استفاده مجدد
//
// فاز ۷ (نسخهٔ ۲۶.۰) — هاردنینگ:
//  ۱) secret پیش‌فرض فقط در توسعه مجاز است؛ در production غیبت AUTH_SECRET
//     یعنی امضای توکن با secret عمومی = جعل توکن برای هر کاربر → boot متوقف می‌شود.
//  ۲) verifyJwt باید exp عددی را الزامی کند (NaN < x همیشه false بود و توکن
//     بدون exp هرگز منقضی نمی‌شد).
//  ۳) گارد CSRF مبتنی بر Origin برای درخواست‌های جهش‌دهندهٔ کوکی‌محور —
//     کوکی‌های SameSite=None بدون بررسی Origin درخواست cross-site را می‌پذیرفتند.
const DEV_FALLBACK_SECRET = 'kara-mvp-dev-secret-change-in-production'
// فاز P5 (باگ بیلد عملیاتی): پرتاب در سطح ماژول، بیلد production را می‌شکست —
// Turbopack هنگام «جمع‌آوری دادهٔ صفحه‌ها» ماژول‌های مسیر را import و ارزیابی می‌کند
// و در محیط بیلد، AUTH_SECRET (متغیر زمان اجرا) موجود نیست؛ یعنی `next build`
// بدون secret همیشه شکست می‌خورد و بیلد عملیاتی هرگز سرتاسری سبز نشده بود.
// حل تنبل: secret در اولین کاربرد رمزنگاری حل می‌شود؛ دروازهٔ استقرار (deploy.ts
// در instrumentation) همچنان بوت production بدون AUTH_SECRET را fail-fast می‌کند
// و این گاردِ دومِ دفاعی روی اولین امضا/وارسی نیز می‌ماند.
let cachedSecret: string | undefined
function secret(): string {
  if (cachedSecret !== undefined) return cachedSecret
  const provided = process.env.AUTH_SECRET
  if (provided && provided.length > 0) {
    cachedSecret = provided
    return cachedSecret
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET در محیط production تنظیم نشده است — برای امنیت نشست‌ها الزامی است')
  }
  cachedSecret = DEV_FALLBACK_SECRET
  return cachedSecret
}
const ACCESS_TTL_SEC = 15 * 60
const REFRESH_TTL_SEC = 30 * 24 * 60 * 60

export const ACCESS_COOKIE = 'kara_at'
export const REFRESH_COOKIE = 'kara_rt'

type JwtPayload = { sub: string; sid: string; typ: 'access' | 'refresh'; iat: number; exp: number }

function b64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url')
}

function hmac(data: string): string {
  return createHmac('sha256', secret()).update(data).digest('base64url')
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
    // exp باید عددی باشد — بدون این گارد «undefined * 1000 = NaN» همیشه false بود
    // و توکنِ بدون exp هرگز منقضی نمی‌شد.
    if (payload.typ !== typ || typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) return null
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

// ─── گارد CSRF مبتنی بر Origin (فاز ۷ — نسخهٔ ۲۶.۰) ───
// کوکی‌ها روی HTTPS با SameSite=None ست می‌شوند (بستر iframe)؛ بدون بررسی Origin،
// درخواست cross-site از سایت مخرب با کوکی قربانی به همهٔ عملیات جهش‌دهنده می‌رسید.
// قاعده: فقط درخواست‌های جهش‌دهندهٔ «کوکی‌محور» بررسی می‌شوند؛ درخواست‌های
// Bearer (کلاینت غیرمرورگری/آزمون/iframe بلاک‌کنندهٔ کوکی) و GET/HEAD معاف‌اند.
// Host از هدر Host یا X-Forwarded-Host خوانده می‌شود (Caddy مقدار {host} را
// دست‌نخورده پاس می‌دهد) و origin محلی (localhost/127.0.0.1) در توسعه پذیرفته است.
function hostIsLocal(h: string): boolean {
  return /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/.test(h)
}

export function assertCsrfForCookieMutation(req: NextRequest): void {
  const method = req.method.toUpperCase()
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return
  const origin = req.headers.get('origin')
  if (!origin) return // کلاینت غیرمرورگری بدون Origin — مسیر CSRF مرورگری نیست
  let originHost: string
  try {
    originHost = new URL(origin).host
  } catch {
    throw new ApiError('منشأ درخواست نامعتبر است', 403, 'CSRF_REJECTED')
  }
  if (!originHost) throw new ApiError('منشأ درخواست نامعتبر است', 403, 'CSRF_REJECTED')
  const fwdHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const host = fwdHost || req.headers.get('host')
  if (host && originHost === host) return
  // توسعه: ارجاع محلی با میزبان محلی (با هر پورت) پذیرفته می‌شود
  if (hostIsLocal(originHost) && (!host || hostIsLocal(host))) return
  throw new ApiError('درخواست از منشأ غیرمجاز رد شد (CSRF)', 403, 'CSRF_REJECTED')
}

// حل احراز هویت با نگه‌داشتن مسیر (کوکی یا Bearer) — مسیر لازم برای گارد CSRF
type AuthResolution = { user: AuthUser; via: 'cookie' | 'bearer' }

async function resolveAuth(req: NextRequest): Promise<AuthResolution | null> {
  // اولویت: کوکی httpOnly؛ در بسترهای بلاک‌کننده کوکی، فالبک Bearer.
  // هر دو مسیر مستقل حل می‌شوند: کوکی با امضای معتبر اما کاربر ناموجود
  // (مثلاً پس از ریست دیتابیس) هرگز نباید Bearer زنده‌ی همان درخواست را پوشش دهد.
  const cookieUser = await userFromPayload(verifyJwt(req.cookies.get(ACCESS_COOKIE)?.value, 'access'))
  if (cookieUser) return { user: cookieUser, via: 'cookie' }
  const bearerUser = await userFromPayload(verifyJwt(getBearerToken(req), 'access'))
  if (bearerUser) return { user: bearerUser, via: 'bearer' }
  return null
}

export async function getAuthUser(req: NextRequest): Promise<AuthUser | null> {
  return (await resolveAuth(req))?.user ?? null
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
  const auth = await resolveAuth(req)
  if (!auth) throw new ApiError('نشست منقضی یا نامعتبر است', 401, 'TOKEN_EXPIRED')
  // بازرسی ظرفیت/امنیت: گارد سراسری نرخ روی API احرازشده — پایان «هر کاربر
  // احرازشده بدون هیچ سقفی» که مسیر DoS نرخ‌بالای کلاینت معیوب یا توکن سرقتی را
  // باز می‌گذاشت. دو لایه: IP واقعی (از گیت‌وی؛ در توسعه/هارنس 'local' معاف) و
  // کاربر احرازشده. سقف‌ها برای رفتار واقعی UI (polling هر ۳۰ث + کار روزانه)
  // بسیار دور از برخوردند و فقط لوپ معیوب/سرریز عمدی را می‌بُرند.
  const ip = clientIp(req)
  // لوکال‌هاست (توسعه/هارنس/تست بار) معاف — در عملیات Caddy IP واقعی کلاینت می‌گذارد
  // و درخواست‌های loopback فقط بررسی سلامت داخلی‌اند. نکته: Next روی درخواست مستقیم
  // محلی x-forwarded-for: 127.0.0.1 می‌گذارد؛ باید همان هم معاف شود.
  const isLoopback = ip === 'local' || /^(127\.0\.0\.1|\[::1\]|::1|localhost)/.test(ip)
  if (!isLoopback) {
    const rlIp = rateLimit(`api:ip:${ip}`, 1200, 60 * 1000)
    if (!rlIp.allowed) {
      throw new ApiError(
        `ترافیک از این آدرس بیش از حد مجاز است. ${Math.ceil(rlIp.retryAfterSec)} ثانیه دیگر تلاش کنید.`,
        429,
        'RATE_LIMITED',
      )
    }
  }
  const rlUser = rateLimit(`api:user:${auth.user.id}`, 3600, 60 * 1000)
  if (!rlUser.allowed) {
    throw new ApiError(
      `ترافیک حساب شما بیش از حد مجاز است. ${Math.ceil(rlUser.retryAfterSec)} ثانیه دیگر تلاش کنید.`,
      429,
      'RATE_LIMITED',
    )
  }
  // فاز ۷: درخواست جهش‌دهندهٔ کوکی‌محور از منشأ ناهم‌میزبان رد می‌شود
  if (auth.via === 'cookie') assertCsrfForCookieMutation(req)
  return auth.user
}

// ─── فاز ۹ (نسخهٔ ۲۸.۰): گیت کلیدهای API سازمانی ───
// کلید API فقط-خواندنی است: فقط درخواست‌های GET سازمان‌دامنه پذیرفته می‌شود؛
// هر مسیر جهش‌دهنده (POST/PATCH/DELETE) و هر مسیر نقش‌محور خاص (OWNER/ADMIN و...)
// به‌صورت پیش‌فرض رد می‌شود. نقش مؤثر کلید در context = VIEWER.
export async function requireApiKeyContext(
  req: NextRequest,
  allowedRoles: string[],
): Promise<OrgContext | null> {
  const bearer = getBearerToken(req)
  if (!bearer || !bearer.startsWith(API_KEY_PREFIX_TOKEN)) return null
  const identity = await resolveApiKey(bearer)
  if (!identity) throw new ApiError('کلید API نامعتبر یا ابطال‌شده است', 401, 'API_KEY_INVALID')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    throw new ApiError('کلیدهای API فقط-خواندنی‌اند — عملیات جهش‌دهنده مجاز نیست', 403, 'API_KEY_READ_ONLY')
  }
  // مسیرهای با نقش خاص (OWNER/ADMIN و...) با کلید API مجاز نیستند — کلید فقط دسترسی عمومی خواندن دارد
  if (allowedRoles.length > 0) {
    throw new ApiError('کلیدهای API به مسیرهای نقش‌محور دسترسی ندارند', 403, 'API_KEY_FORBIDDEN_ROUTE')
  }
  // فاز ۱۳: محدودساز نرخ ترافیک کلید — پیش‌تر نگهدارندهٔ کلید می‌توانست
  // /api/reports و /api/wallet را بی‌کران poll کند (سنگین‌ترین نقاط محاسبه)
  const krl = rateLimit(`apikey:${identity.keyId}`, 120, 60 * 1000)
  if (!krl.allowed) {
    throw new ApiError(
      `ترافیک کلید API بیش از حد مجاز است. ${Math.ceil(krl.retryAfterSec)} ثانیه دیگر تلاش کنید.`,
      429,
      'RATE_LIMITED',
    )
  }
  const org = await db.organization.findUnique({
    where: { id: identity.orgId },
    select: { id: true, name: true, status: true, currencyUnit: true },
  })
  if (!org || org.status !== 'ACTIVE') {
    throw new ApiError('سازمان کلید API فعال نیست', 403, 'ORG_SUSPENDED')
  }
  const creator = await db.user.findUnique({ where: { id: identity.createdById } })
  if (!creator || creator.status === 'DELETED') {
    throw new ApiError('کاربر سازندهٔ کلید دیگر فعال نیست — کلید جدید بسازید', 401, 'API_KEY_INVALID')
  }
  return {
    user: {
      id: creator.id,
      phone: creator.phone,
      name: creator.name,
      systemRole: creator.systemRole,
      status: creator.status,
    },
    member: { id: `apikey:${identity.keyId}`, role: 'VIEWER' },
    org: { id: org.id, name: org.name, status: org.status, currencyUnit: org.currencyUnit },
  }
}

export function requireSystemRole(user: AuthUser, ...roles: string[]) {
  if (!roles.includes(user.systemRole)) {
    throw new ApiError('دسترسی غیرمجاز است', 403, 'FORBIDDEN')
  }
}

export type OrgContext = {
  user: AuthUser
  member: { id: string; role: string }
  org: { id: string; name: string; status: string; currencyUnit: string }
}

// فاز ۱۱ (نسخهٔ ۳۰.۰) — حل‌گر عضویت فعال: اگر کاربر سازمانی را انتخاب کرده باشد
// (activeOrgId) و هنوز عضو ACTIVE آن باشد، همان سازمان برگردانده می‌شود؛
// در غیر این صورت اولین عضویت ACTIVE (رفتار سازگار با گذشته).
// این تابع منبع واحد حل سازمان فعال برای requireOrgContext، /api/me،
// اعلان‌ها و تیکت‌هاست — پایان «اولین عضویت همیشه برنده» برای کاربر چندسازمانی.
export async function resolveActiveMembership(userId: string) {
  const pref = await db.user.findUnique({
    where: { id: userId },
    select: { activeOrgId: true },
  })
  if (pref?.activeOrgId) {
    const picked = await db.orgMember.findFirst({
      where: { userId, orgId: pref.activeOrgId, status: 'ACTIVE' },
      include: { org: true },
    })
    if (picked) return picked
  }
  return db.orgMember.findFirst({
    where: { userId, status: 'ACTIVE' },
    orderBy: { createdAt: 'asc' },
    include: { org: true },
  })
}

export async function requireOrgContext(
  req: NextRequest,
  ...allowedRoles: string[]
): Promise<OrgContext> {
  // فاز ۹: مسیر کلید API — فقط Bearer با پیشوند kara_sk_ و فقط GET (گیت داخلی، ناکام رد)
  const apiKeyCtx = await requireApiKeyContext(req, allowedRoles)
  if (apiKeyCtx) return apiKeyCtx
  const user = await requireUser(req)
  // فاز ۱۱: عضویت فعال با احترام به انتخاب سازمان کاربر (مرور چندسازمانی)
  const member = await resolveActiveMembership(user.id)
  if (!member) throw new ApiError('شما عضو هیچ سازمانی نیستید', 403, 'NO_ORG')
  if (member.org.status === 'SUSPENDED') {
    throw new ApiError('سازمان شما توسط ادمین سامانه تعلیق شده است', 403, 'ORG_SUSPENDED')
  }
  if (allowedRoles.length > 0 && !allowedRoles.includes(member.role)) {
    throw new ApiError('نقش شما مجاز به این عملیات نیست', 403, 'FORBIDDEN')
  }
  // فاز ۱۳ (نسخهٔ ۳۲.۰): بامپ نسخهٔ کش به «پس از ثبت جهش» منتقل شد — سازمان در صفٔ
  // بامپ درخواست ثبت می‌شود و handle در finally (پس از commit تراکنش) بامپ می‌کند.
  // پیش‌تر بامپ قبل از اجرای هندلر بود و GET هم‌زمان، دادهٔ پیش-از-نوشتن را زیر
  // کلید نسخهٔ جدید ذخیره می‌کرد تا پایان TTL (۴۵–۱۲۰ ثانیه) کهنه می‌ماند.
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    markOrgMutation(member.org.id)
  }
  return {
    user,
    member: { id: member.id, role: member.role },
    org: {
      id: member.org.id,
      name: member.org.name,
      status: member.org.status,
      currencyUnit: member.org.currencyUnit,
    },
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
