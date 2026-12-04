'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api, ApiClientError, clearSession } from '@/lib/client/api'
import { type Me } from '@/lib/types'
import { AuthFlow } from './auth/AuthFlow'
import { AppShell } from './shell/AppShell'
import { AdminShell } from './shell/AdminShell'
import { CreateOrgScreen } from './auth/CreateOrgScreen'
import { PublicPayScreen } from './views/PublicPayScreen'
import { Loading } from './bits'

type Phase = 'loading' | 'auth' | 'createOrg' | 'app' | 'admin'

// دلتا ۴.۰-۳: لینک پرداخت عمومی — ریشه با ?pay=token صفحه پرداخت بدون ورود را باز می‌کند
function readPayToken(): string | null {
  try {
    const p = new URLSearchParams(window.location.search).get('pay')
    return p && /^[a-f0-9]{32}$/.test(p) ? p : null
  } catch {
    return null
  }
}

// نقش‌های سیستمی که به پنل ادمین راه دارند (هماهنگ با requireSystemRole در APIها)
const ADMIN_SYSTEM_ROLES = ['SUPERADMIN', 'FINANCE', 'SUPPORT', 'CONTENT', 'AUDITOR']

// ماشین حالت کل برنامه — تک‌صفحه‌ای با ناوبری داخلی
// (محدودیت محیط: کاربر فقط مسیر / را می‌بیند؛ همه پنل‌ها در همین صفحه رندر می‌شوند)
export function KaraApp() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [me, setMe] = useState<Me | null>(null)
  // دلتا ۴.۰-۳: توکن لینک پرداخت عمومی — lazy initial state (یک‌بار در mount)
  const [payToken, setPayToken] = useState<string | null>(() => readPayToken())

  const loadMe = useCallback(async (): Promise<Phase> => {
    try {
      const data = await api.get<Me>('/api/me')
      setMe(data)
      if (ADMIN_SYSTEM_ROLES.includes(data.user.systemRole)) return 'admin'
      if (data.needsOrg) return 'createOrg'
      return 'app'
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) return 'auth'
      toast.error(error instanceof ApiClientError ? error.message : 'خطای ارتباط با سرور')
      return 'auth'
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    api
      .get<Me>('/api/me')
      .then((data) => {
        if (cancelled) return
        setMe(data)
        if (ADMIN_SYSTEM_ROLES.includes(data.user.systemRole)) setPhase('admin')
        else if (data.needsOrg) setPhase('createOrg')
        else setPhase('app')
      })
      .catch((error) => {
        if (cancelled) return
        if (error instanceof ApiClientError && error.status === 401) {
          setPhase('auth')
        } else {
          toast.error(error instanceof ApiClientError ? error.message : 'خطای ارتباط با سرور')
          setPhase('auth')
        }
      })
    return () => {
      cancelled = true
    }
  }, [loadMe])

  const handleDone = useCallback(async () => {
    const next = await loadMe()
    setPhase(next)
  }, [loadMe])

  const handleLogout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout')
    } catch {
      // حتی در خطا، به صفحه ورود می‌رویم
    }
    clearSession()
    setMe(null)
    setPhase('auth')
    toast.success('از حساب خارج شدید')
  }, [])

  if (phase === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loading label="کارا در حال آماده‌سازی..." />
      </div>
    )
  }

  // لینک پرداخت عمومی — اولویت بر همه فازها (بدون نیاز به نشست)
  if (payToken) {
    return (
      <PublicPayScreen
        token={payToken}
        onExit={() => {
          // پاکسازی URL و بازگشت به جریان عادی برنامه
          try {
            window.history.replaceState(null, '', window.location.pathname)
          } catch {}
          setPayToken(null)
        }}
      />
    )
  }

  if (phase === 'auth') {
    return <AuthFlow onDone={handleDone} />
  }

  if (phase === 'createOrg') {
    return <CreateOrgScreen onDone={handleDone} />
  }

  if (phase === 'admin' && me) {
    return <AdminShell me={me} onLogout={handleLogout} />
  }

  if (me && me.org) {
    return <AppShell me={me} onRefreshMe={handleDone} onLogout={handleLogout} />
  }

  return <AuthFlow onDone={handleDone} />
}
