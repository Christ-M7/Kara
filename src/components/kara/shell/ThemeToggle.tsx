'use client'

// کلید تغییر تم روشن/تاریک — با جلوگیری از hydration mismatch بدون setState در effect
import { useSyncExternalStore } from 'react'
import { useTheme } from 'next-themes'
import { Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'

// subscribe هیچ‌وقت تغییری اعلام نمی‌کند؛ فقط برای تمایز سرور/کلاینت استفاده می‌شود
const emptySubscribe = () => () => {}
const getSnapshot = () => true
const getServerSnapshot = () => false

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(emptySubscribe, getSnapshot, getServerSnapshot)

  const isDark = mounted && resolvedTheme === 'dark'

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={isDark ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
      title={isDark ? 'حالت روشن' : 'حالت تاریک'}
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
    >
      {/* رندر سرور همیشه Sun — پس از mount همگام می‌شود */}
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </Button>
  )
}
