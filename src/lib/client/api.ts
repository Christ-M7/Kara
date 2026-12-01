// لایه API کلاینت — دو مکانیزم نشست موازی:
// ۱) کوکی‌های httpOnly (بستر مرورگر عادی)
// ۲) فالبک Bearer + ذخیره‌سازی لایه‌ای (بسترهای بلاک‌کننده کوکی مثل iframe کراس‌سایت پنل پیش‌نمایش)
//
// ریشه باگ «کد درست اما بازگشت به صفحه ورود»: در iframe کراس‌سایت، کوکی‌های شخص‌ثالث
// بلاک می‌شوند و sessionStorage هم با بازآفرینی iframe از بین می‌رود → توکن‌ها در هر نوسازی صفحه پاک می‌شدند.
// راه‌حل: localStorage (انبار پارتیشن‌بندی‌شدهٔ پایدار) اولویت دارد؛ sessionStorage و حافظه فالبک هستند.
// در 401/TOKEN_EXPIRED یک‌بار refresh (single-flight) و تلاش مجدد انجام می‌شود.

export class ApiClientError extends Error {
  status: number
  code: string | null

  constructor(message: string, status: number, code: string | null) {
    super(message)
    this.status = status
    this.code = code
  }
}

type Body<T> = { ok?: boolean; data?: T; message?: string; code?: string | null }

const ACCESS_KEY = 'kara_at'
const REFRESH_KEY = 'kara_rt'
const memory: { access: string | null; refresh: string | null } = { access: null, refresh: null }

function probeStorage(kind: 'local' | 'session'): Storage | null {
  try {
    const s = kind === 'local' ? window.localStorage : window.sessionStorage
    s.setItem('__kara_probe', '1')
    s.removeItem('__kara_probe')
    return s
  } catch {
    return null
  }
}

// انبارهای در دسترس یک‌بار در بارگذاری ماژول تشخیص داده می‌شوند
const localStore = typeof window === 'undefined' ? null : probeStorage('local')
const sessionStore = typeof window === 'undefined' ? null : probeStorage('session')

function readStore(key: string): string | null {
  if (localStore) {
    const v = localStore.getItem(key)
    if (v) return v
  }
  if (sessionStore) {
    const v = sessionStore.getItem(key)
    if (v) return v
  }
  return null
}

function writeStore(key: string, value: string | null) {
  // نوشتن در همه انبارهای در دسترس — حداکثر پوشش دوام
  for (const store of [localStore, sessionStore]) {
    if (!store) continue
    try {
      if (value === null) store.removeItem(key)
      else store.setItem(key, value)
    } catch {
      // انبار پر یا بلاک — بی‌اهمیت، لایه بعدی پوشش می‌دهد
    }
  }
}

// ذخیره توکن‌های دریافتی از verify/refresh — حافظه + localStorage + sessionStorage
export function saveSession(accessToken?: string, refreshToken?: string) {
  if (accessToken) {
    memory.access = accessToken
    writeStore(ACCESS_KEY, accessToken)
  }
  if (refreshToken) {
    memory.refresh = refreshToken
    writeStore(REFRESH_KEY, refreshToken)
  }
}

export function clearSession() {
  memory.access = null
  memory.refresh = null
  writeStore(ACCESS_KEY, null)
  writeStore(REFRESH_KEY, null)
}

function getAccess(): string | null {
  if (memory.access) return memory.access
  memory.access = readStore(ACCESS_KEY)
  return memory.access
}

function getRefresh(): string | null {
  if (memory.refresh) return memory.refresh
  memory.refresh = readStore(REFRESH_KEY)
  return memory.refresh
}

// single-flight: درخواست‌های موازی 401 فقط یک‌بار refresh را اجرا می‌کنند
let refreshInFlight: Promise<boolean> | null = null

async function performRefresh(): Promise<boolean> {
  const body = getRefresh() ? { refreshToken: getRefresh() } : {}
  const res = await fetch('/api/auth/refresh', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) return false
  try {
    const data = (await res.json()) as Body<{ accessToken?: string; refreshToken?: string }>
    if (data.ok && data.data?.accessToken) {
      saveSession(data.data.accessToken, data.data.refreshToken)
      return true
    }
  } catch {
    // پاسخ JSON نامعتبر
  }
  return false
}

async function refreshOnce(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = performRefresh().finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

async function request<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  const headers = new Headers(init?.headers)
  if (!headers.has('content-type') && init?.body) headers.set('content-type', 'application/json')
  const access = getAccess()
  if (access && !headers.has('authorization')) headers.set('authorization', `Bearer ${access}`)

  const res = await fetch(path, { ...init, credentials: 'same-origin', headers })
  let body: Body<T> = {}
  try {
    body = (await res.json()) as Body<T>
  } catch {
    body = {}
  }
  if (res.ok && body.ok) return body.data as T

  if (res.status === 401 && !retried) {
    const refreshed = await refreshOnce()
    if (refreshed) return request<T>(path, init, true)
    clearSession()
    throw new ApiClientError('نشست منقضی شده است؛ دوباره وارد شوید', 401, 'SESSION_EXPIRED')
  }
  throw new ApiClientError(body.message ?? 'خطای ارتباط با سرور', res.status, body.code ?? null)
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(data ?? {}) }),
  patch: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(data ?? {}) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
}

// fetch احراز هویت‌شده برای دانلود باینری/فایل (خروجی JSON سازمان) —
// همان پوشش Bearer را اعمال می‌کند؛ برای پاسخ‌های غیر JSON استفاده می‌شود
export async function authedFetch(path: string): Promise<Response> {
  const headers = new Headers()
  const access = getAccess()
  if (access) headers.set('authorization', `Bearer ${access}`)
  const res = await fetch(path, { credentials: 'same-origin', headers })
  if (res.status === 401) {
    const refreshed = await refreshOnce()
    if (refreshed) {
      const retryHeaders = new Headers()
      const retryAccess = getAccess()
      if (retryAccess) retryHeaders.set('authorization', `Bearer ${retryAccess}`)
      return fetch(path, { credentials: 'same-origin', headers: retryHeaders })
    }
    clearSession()
  }
  return res
}
