// لایه API کلاینت — دو مکانیزم نشست موازی:
// ۱) کوکی‌های httpOnly (بستر مرورگر عادی)
// ۲) فالبک Bearer + sessionStorage (بسترهای بلاک‌کننده کوکی مثل iframe کراس‌سایت پنل پیش‌نمایش)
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

function safeStorage(): Storage | null {
  try {
    const s = window.sessionStorage
    s.setItem('__kara_probe', '1')
    s.removeItem('__kara_probe')
    return s
  } catch {
    return null
  }
}

// ذخیره توکن‌های دریافتی از verify/refresh — هم حافظه، هم sessionStorage برای بازیابی پس از reload
export function saveSession(accessToken?: string, refreshToken?: string) {
  if (accessToken) memory.access = accessToken
  if (refreshToken) memory.refresh = refreshToken
  const store = safeStorage()
  if (store) {
    if (accessToken) store.setItem(ACCESS_KEY, accessToken)
    if (refreshToken) store.setItem(REFRESH_KEY, refreshToken)
  }
}

export function clearSession() {
  memory.access = null
  memory.refresh = null
  try {
    window.sessionStorage.removeItem(ACCESS_KEY)
    window.sessionStorage.removeItem(REFRESH_KEY)
  } catch {
    // بستر بدون دسترسی ذخیره‌سازی — بی‌اهمیت
  }
}

function getAccess(): string | null {
  if (memory.access) return memory.access
  try {
    memory.access = window.sessionStorage.getItem(ACCESS_KEY)
  } catch {
    memory.access = null
  }
  return memory.access
}

function getRefresh(): string | null {
  if (memory.refresh) return memory.refresh
  try {
    memory.refresh = window.sessionStorage.getItem(REFRESH_KEY)
  } catch {
    memory.refresh = null
  }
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
