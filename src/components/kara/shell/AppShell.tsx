'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { api } from '@/lib/client/api'
import { formatToman } from '@/lib/money'
import { ORG_ROLES, SUB_STATUS } from '@/lib/labels'
import { type Me } from '@/lib/types'
import { NotificationsBell } from './NotificationsBell'
import {
  BadgeCheck,
  FileText,
  Gift,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Settings,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react'
import { DashboardView } from '../views/DashboardView'
import { CustomersView } from '../views/CustomersView'
import { InvoicesView } from '../views/InvoicesView'
import { WalletView } from '../views/WalletView'
import { SubscriptionView } from '../views/SubscriptionView'
import { AffiliateView } from '../views/AffiliateView'
import { TeamView } from '../views/TeamView'
import { TicketsView } from '../views/TicketsView'
import { SettingsView } from '../views/SettingsView'

const NAV = [
  { key: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
  { key: 'customers', label: 'مشتریان', icon: Users },
  { key: 'invoices', label: 'فاکتورها', icon: FileText },
  { key: 'wallet', label: 'کیف پول', icon: Wallet },
  { key: 'subscription', label: 'اشتراک', icon: BadgeCheck },
  { key: 'affiliate', label: 'همکاری در فروش', icon: Gift },
  { key: 'team', label: 'تیم', icon: UserPlus },
  { key: 'tickets', label: 'تیکت‌ها', icon: LifeBuoy },
  { key: 'settings', label: 'تنظیمات', icon: Settings },
] as const

type ViewKey = (typeof NAV)[number]['key']

// پوسته سازمانی — سایدبار RTL، هدر با وضعیت اشتراک، فوتر چسبنده
export function AppShell({ me, onRefreshMe, onLogout }: { me: Me; onRefreshMe: () => Promise<void>; onLogout: () => Promise<void> }) {
  const [view, setView] = useState<ViewKey>('dashboard')
  const [mobileOpen, setMobileOpen] = useState(false)
  const org = me.org!

  const nav = (
    <nav className="flex flex-col gap-1 p-3">
      {NAV.map((item) => {
        const Icon = item.icon
        const active = view === item.key
        return (
          <button
            key={item.key}
            onClick={() => {
              setView(item.key)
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
          {/* منوی موبایل */}
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="باز کردن منو">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-64 p-0">
              <SheetTitle className="px-4 pt-4 text-base">کارا — {org.name}</SheetTitle>
              <div className="mt-2">{nav}</div>
            </SheetContent>
          </Sheet>

          <Link href="/" className="flex items-center gap-2" aria-label="صفحه اصلی کارا">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground text-base font-black">
              ک
            </span>
            <span className="hidden font-bold sm:inline">{org.name}</span>
          </Link>

          <div className="ms-auto flex items-center gap-2">
            {org.subscription ? (
              <Badge variant="outline" className="hidden sm:inline-flex">
                پلن {org.subscription.planName}
                <span className="mx-1">·</span>
                {SUB_STATUS[org.subscription.status] ?? org.subscription.status}
              </Badge>
            ) : null}
            <Badge variant="outline" className="font-medium">
              {formatToman(org.walletBalance)} تومان
            </Badge>
            <NotificationsBell />
            <span className="hidden text-xs text-muted-foreground md:inline" dir="ltr">
              {me.user.phone}
            </span>
            <span className="text-xs text-muted-foreground lg:hidden">{ORG_ROLES[org.role]}</span>
            <Button variant="ghost" size="icon" onClick={onLogout} aria-label="خروج از حساب">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {/* سایدبار دسکتاپ */}
        <aside className="hidden w-60 shrink-0 border-e bg-background lg:block">
          <div className="sticky top-14">
            <p className="px-4 pt-4 text-xs font-semibold text-muted-foreground">کارا — {ORG_ROLES[org.role]}</p>
            {nav}
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 p-3 sm:p-4 md:p-6">
            {view === 'dashboard' ? <DashboardView me={me} onNavigate={(v) => setView(v as ViewKey)} /> : null}
            {view === 'customers' ? <CustomersView /> : null}
            {view === 'invoices' ? <InvoicesView me={me} onRefreshMe={onRefreshMe} /> : null}
            {view === 'wallet' ? <WalletView me={me} onRefreshMe={onRefreshMe} /> : null}
            {view === 'subscription' ? <SubscriptionView me={me} onRefreshMe={onRefreshMe} onNavigate={(v) => setView(v as ViewKey)} /> : null}
            {view === 'affiliate' ? <AffiliateView /> : null}
            {view === 'team' ? <TeamView me={me} /> : null}
            {view === 'tickets' ? <TicketsView scope="org" /> : null}
            {view === 'settings' ? <SettingsView me={me} onRefreshMe={onRefreshMe} onLogout={onLogout} /> : null}
          </div>

          <footer className="mt-auto border-t bg-background px-4 py-3 text-center text-xs text-muted-foreground pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            کارا — پلتفرم اداره مجازی کسب‌وکار (نسخه ۲.۱) · پیامک، درگاه و مؤدیان در این محیط شبیه‌سازی شده‌اند
          </footer>
        </main>
      </div>
    </div>
  )
}

