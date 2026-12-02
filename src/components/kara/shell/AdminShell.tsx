'use client'

/*
  پوسته پنل مدیریت کارا — همان زبان بصری «آرورا»
  هدر شیشه‌ای با لوگوی گرادیانی + پالت فرمان Ctrl+K (نماهای ادمین) + سایدبار نقش‌محور
  امضای props (me / onLogout)، آرایه ADMIN_NAV و ناوبری RBAC بدون تغییر حفظ شده است.
*/

import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { type Me } from '@/lib/types'
import { SYSTEM_ROLES } from '@/lib/labels'
import { NotificationsBell } from './NotificationsBell'
import { ThemeToggle } from './ThemeToggle'
import { CommandPalette } from './CommandPalette'
import {
  Building2,
  FileClock,
  Gift,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  ReceiptText,
  Search,
  Shield,
  SlidersHorizontal,
} from 'lucide-react'
import { AdminDashboardView } from '../admin/AdminDashboardView'
import { AdminOrgsView } from '../admin/AdminOrgsView'
import { AdminUsersView } from '../admin/AdminUsersView'
import { AdminPaymentsView } from '../admin/AdminPaymentsView'
import { AdminAffiliateView } from '../admin/AdminAffiliateView'
import { AuditLogView } from '../admin/AuditLogView'
import { AdminConfigView } from '../admin/AdminConfigView'
import { TicketsView } from '../views/TicketsView'

// ناوبری ادمین فیلترشده بر نقش (RBAC)
const ADMIN_NAV = [
  { key: 'dashboard', label: 'داشبورد', icon: LayoutDashboard, roles: ['SUPERADMIN', 'FINANCE', 'SUPPORT', 'CONTENT', 'AUDITOR'] },
  { key: 'orgs', label: 'سازمان‌ها', icon: Building2, roles: ['SUPERADMIN', 'FINANCE', 'SUPPORT', 'AUDITOR'] },
  { key: 'users', label: 'کاربران', icon: Shield, roles: ['SUPERADMIN'] },
  { key: 'payments', label: 'تراکنش‌ها', icon: ReceiptText, roles: ['SUPERADMIN', 'FINANCE'] },
  { key: 'affiliate', label: 'همکاری در فروش', icon: Gift, roles: ['SUPERADMIN', 'FINANCE'] },
  { key: 'tickets', label: 'تیکت‌ها', icon: ListChecks, roles: ['SUPERADMIN', 'SUPPORT'] },
  { key: 'audit', label: 'لاگ ممیز', icon: FileClock, roles: ['SUPERADMIN', 'FINANCE', 'SUPPORT', 'CONTENT', 'AUDITOR'] },
  { key: 'config', label: 'پیکربندی', icon: SlidersHorizontal, roles: ['SUPERADMIN'] },
] as const

type AdminViewKey = 'dashboard' | 'orgs' | 'users' | 'payments' | 'affiliate' | 'tickets' | 'audit' | 'config'

// استایل kbd میان‌بر داخل دکمه جستجو
const KBD =
  'inline-flex h-5 items-center rounded-md border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground'

// پوسته پنل ادمین — ناوبری بر اساس نقش سیستمی
export function AdminShell({ me, onLogout }: { me: Me; onLogout: () => Promise<void> }) {
  const role = me.user.systemRole
  const [view, setView] = useState<AdminViewKey>('dashboard')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const allowedNav = ADMIN_NAV.filter((item) => (item.roles as readonly string[]).includes(role))
  const effectiveView: AdminViewKey = allowedNav.some((n) => n.key === view) ? view : 'dashboard'

  // میان‌بر کیبورد Ctrl+K / ⌘K برای باز کردن پالت فرمان (Esc را خود cmdk می‌بندد)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ناوبری مشترک سایدبار، منوی موبایل و پالت فرمان
  const go = (v: string) => {
    setView(v as AdminViewKey)
    setMobileOpen(false)
    setPaletteOpen(false)
  }

  const nav = (
    <nav className="flex flex-col gap-1 p-3">
      {allowedNav.map((item) => {
        const Icon = item.icon
        const active = effectiveView === item.key
        return (
          <button
            key={item.key}
            onClick={() => go(item.key)}
            className={`flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-all ${
              active
                ? 'gradient-brand text-white shadow-md shadow-fuchsia-500/25'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
            aria-current={active ? 'page' : undefined}
          >
            <Icon className="h-4 w-4" />
            {item.label}
          </button>
        )
      })}
    </nav>
  )

  return (
    <div className="min-h-screen flex flex-col bg-muted/30 dark:bg-background">
      {/* هاله‌های آرورا — پس‌زمینه صحنه */}
      <div className="aurora" aria-hidden />

      <header className="sticky top-0 z-40 glass border-b">
        <div className="flex h-14 items-center gap-2 px-3 md:gap-3 md:px-6">
          {/* منوی موبایل با هدر گرادیانی */}
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="باز کردن منو">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-72 overflow-y-auto scroll-slim p-0 [&>button]:text-white/80 [&>button]:hover:text-white">
              <div className="gradient-brand px-4 py-5 text-white">
                {/* نوار کوچک گرادیانی + عنوان پنل */}
                <span className="block h-1 w-10 rounded-full bg-white/50" aria-hidden />
                <SheetTitle className="mt-3 text-base font-bold text-white">پنل مدیریت کارا</SheetTitle>
                <p className="mt-1 text-xs text-white/80">{SYSTEM_ROLES[role] ?? role}</p>
              </div>
              <div className="mt-2">{nav}</div>
            </SheetContent>
          </Sheet>

          {/* لوگوی گرادیانی + عنوان پنل مدیریت */}
          <span className="flex h-8 w-8 items-center justify-center rounded-lg gradient-brand text-base font-black text-white glow-brand" aria-hidden>
            ک
          </span>
          <span className="font-bold">پنل مدیریت</span>
          <Badge variant="outline" className="hidden sm:inline-flex">
            {SYSTEM_ROLES[role] ?? role}
          </Badge>

          {/* دکمه پالت فرمان — دسکتاپ با متن و میان‌بر، موبایل فقط آیکون */}
          <Button
            variant="outline"
            size="sm"
            className="hidden text-muted-foreground md:inline-flex"
            onClick={() => setPaletteOpen(true)}
            aria-label="باز کردن پالت فرمان"
          >
            <Search className="h-4 w-4" />
            جستجوی سریع
            <kbd className={KBD} dir="ltr">
              Ctrl K
            </kbd>
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="md:hidden"
            onClick={() => setPaletteOpen(true)}
            aria-label="باز کردن پالت فرمان"
          >
            <Search className="h-4 w-4" />
          </Button>

          <div className="ms-auto flex items-center gap-2">
            <NotificationsBell />
            <ThemeToggle />
            <span className="hidden text-xs text-muted-foreground md:inline" dir="ltr">
              {me.user.phone}
            </span>
            <Button variant="ghost" size="icon" onClick={onLogout} aria-label="خروج از حساب">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {/* سایدبار دسکتاپ */}
        <aside className="hidden w-60 shrink-0 border-e bg-background/60 backdrop-blur lg:block dark:bg-card/40">
          <div className="sticky top-14">
            {/* کارت کوچک اطلاعات نقش سیستمی */}
            <div className="mx-3 mt-4 rounded-xl border bg-card/70 p-3">
              <div className="flex items-center gap-2.5">
                <span className="h-9 w-1 rounded-full gradient-brand shrink-0" aria-hidden />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">پنل مدیریت</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{SYSTEM_ROLES[role] ?? role}</p>
                </div>
              </div>
            </div>
            {nav}
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 p-3 sm:p-4 md:p-6">
            {effectiveView === 'dashboard' ? <AdminDashboardView /> : null}
            {effectiveView === 'orgs' ? <AdminOrgsView systemRole={role} /> : null}
            {effectiveView === 'users' ? <AdminUsersView /> : null}
            {effectiveView === 'payments' ? <AdminPaymentsView /> : null}
            {effectiveView === 'affiliate' ? <AdminAffiliateView /> : null}
            {effectiveView === 'tickets' ? <TicketsView scope="admin" /> : null}
            {effectiveView === 'audit' ? <AuditLogView /> : null}
            {effectiveView === 'config' ? <AdminConfigView /> : null}
          </div>

          <footer className="mt-auto border-t bg-background/60 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-xs text-muted-foreground backdrop-blur dark:bg-card/40">
            پنل ادمین کارا — RBAC دوبُعدی (سیستمی + درون‌سازمانی) · همه اقدامات در لاگ ممیز ثبت می‌شود
          </footer>
        </main>
      </div>

      {/* پالت فرمان ادمین — نماهای مجازِ نقشِ فعلی به‌جای گروه ناوبری پیش‌فرض */}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onNavigate={(v) => go(v)}
        onLogout={onLogout}
        navItems={allowedNav.map((item) => ({ key: item.key, label: item.label, icon: item.icon }))}
        quickItems={[]}
        enableSearch={false}
      />
    </div>
  )
}
