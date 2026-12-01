'use client'

import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { type Me } from '@/lib/types'
import { SYSTEM_ROLES } from '@/lib/labels'
import {
  Building2,
  FileClock,
  Gift,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  ReceiptText,
  Shield,
  SlidersHorizontal,
} from 'lucide-react'
import { NotificationsBell } from './NotificationsBell'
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

// پوسته پنل ادمین — ناوبری بر اساس نقش سیستمی
export function AdminShell({ me, onLogout }: { me: Me; onLogout: () => Promise<void> }) {
  const role = me.user.systemRole
  const [view, setView] = useState<AdminViewKey>('dashboard')
  const [mobileOpen, setMobileOpen] = useState(false)

  const allowedNav = ADMIN_NAV.filter((item) => (item.roles as readonly string[]).includes(role))
  const effectiveView: AdminViewKey = allowedNav.some((n) => n.key === view) ? view : 'dashboard'

  const nav = (
    <nav className="flex flex-col gap-1 p-3">
      {allowedNav.map((item) => {
        const Icon = item.icon
        const active = effectiveView === item.key
        return (
          <button
            key={item.key}
            onClick={() => {
              setView(item.key as AdminViewKey)
              setMobileOpen(false)
            }}
            className={`flex h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
              active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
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
    <div className="min-h-screen flex flex-col bg-muted/30">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <div className="flex h-14 items-center gap-3 px-3 md:px-6">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="باز کردن منو">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-64 p-0">
              <SheetTitle className="px-4 pt-4 text-base">پنل ادمین کارا</SheetTitle>
              <div className="mt-2">{nav}</div>
            </SheetContent>
          </Sheet>

          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-900 text-white text-base font-black">
            ک
          </span>
          <span className="font-bold">پنل ادمین کارا</span>
          <Badge variant="outline" className="hidden sm:inline-flex">
            {SYSTEM_ROLES[role] ?? role}
          </Badge>
          <span className="hidden text-xs text-muted-foreground md:inline" dir="ltr">
            {me.user.phone}
          </span>
          <NotificationsBell />
          <Button variant="ghost" size="icon" className="ms-auto" onClick={onLogout} aria-label="خروج از حساب">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="hidden w-60 shrink-0 border-e bg-background lg:block">
          <div className="sticky top-14">{nav}</div>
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

          <footer className="mt-auto border-t bg-background px-4 py-3 text-center text-xs text-muted-foreground pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            پنل ادمین کارا — RBAC دوبُعدی (سیستمی + درون‌سازمانی) · همه اقدامات در لاگ ممیز ثبت می‌شود
          </footer>
        </main>
      </div>
    </div>
  )
}
