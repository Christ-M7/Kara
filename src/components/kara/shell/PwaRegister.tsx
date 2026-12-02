'use client'

/*
  ثبت Service Worker برای تجربه PWA آفلاین (دلتا ۳.۰-۵)
  در Next.js با App Router، ثبت در کلاینت با useEffect انجام می‌شود؛
  هر خطای ثبت بی‌صدا نادیده گرفته می‌شود تا هرگز UX اصلی را خراب نکند.
*/
import { useEffect } from 'react'

export function PwaRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const register = () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* ثبت ناموفق — کاربر همچنان نسخه آنلاین کامل را دارد */
      })
    }
    if (document.readyState === 'complete') {
      register()
    } else {
      window.addEventListener('load', register, { once: true })
      return () => window.removeEventListener('load', register)
    }
  }, [])

  return null
}
