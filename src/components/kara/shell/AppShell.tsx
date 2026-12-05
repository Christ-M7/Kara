'use client'

/*
  پوسته اصلی کارا — زبان بصری «آرورا»
  هدر شیشه‌ای (glass) + لوگوی گرادیانی + پالت فرمان Ctrl+K + سایدبار نیمه‌شفاف RTL
  امضای props (me / onRefreshMe / onLogout) و آرایه NAV بدون تغییر حفظ شده است.
*/

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { formatToman } from '@/lib/money'
import { ORG_ROLES, SUB_STATUS } from '@/lib/labels'
import { type Me } from '@/lib/types'
import { NotificationsBell } from './NotificationsBell'
import { ThemeToggle } from './ThemeToggle'
import { CommandPalette } from './CommandPalette'
import {
  BadgeCheck,
  BarChart3,
  CalendarClock,
  FileText,
  Gift,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Search,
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
import { ReportsView } from '../views/ReportsView'
import { AutomationView } from '../views/AutomationView'
import { ChequesView } from '../views/ChequesView'
import { AssistantChat } from './AssistantChat'

const NAV = [
  { key: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
  { key: 'customers', label: 'مشتریان', icon: Users },
  { key: 'invoices', label: 'فاکتورها', icon: FileText },
  { key: 'cheques', label: 'چک‌ها', icon: Landmark },
  { key: 'automation', label: 'خودکارسازی', icon: CalendarClock },
  { key: 'reports', label: 'گزارش‌ها', icon: BarChart3 },
  { key: 'wallet', label: 'کیف پول', icon: Wallet },
  { key: 'subscription', label: 'اشتراک', icon: BadgeCheck },
  { key: 'affiliate', label: 'همکاری در فروش', icon: Gift },
  { key: 'team', label: 'تیم', icon: UserPlus },
  { key: 'tickets', label: 'تیکت‌ها', icon: LifeBuoy },
  { key: 'settings', label: 'تنظیمات', icon: Settings },
] as const

type ViewKey = (typeof NAV)[number]['key']

// استایل kbd میان‌بر داخل دکمه جستجو
const KBD =
  'inline-flex h-5 items-center rounded-md border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground'

// پوسته سازمانی — سایدبار RTL، هدر شیشه‌ای با وضعیت اشتراک و کیف پول، فوتر چسبنده
// دلتا ۳.۰-۱: انتخاب نتیجه جستجوی سراسری مستقیماً رکورد را در نمای مقصد باز می‌کند
export function AppShell({ me, onRefreshMe, onLogout }: { me: Me; onRefreshMe: () => Promise<void>; onLogout: () => Promise<void> }) {
  const [view, setView] = useState<ViewKey>('dashboard')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  // فوکوس رکورد از جستجوی سراسری — پس از مصرف در نمای مقصد، پاک می‌شود
  const [focus, setFocus] = useState<{ type: 'customer' | 'invoice' | 'ticket'; id: string } | null>(null)
  const org = me.org!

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
    setView(v as ViewKey)
    setMobileOpen(false)
    setPaletteOpen(false)
  }

  // باز کردن مستقیم رکورد یافت‌شده در جستجوی سراسری (دلتا ۳.۰-۱)
  const openRecord = (type: 'customer' | 'invoice' | 'ticket', id: string, targetView: string) => {
    setFocus({ type, id })
    go(targetView)
  }

  const nav = (
    <nav className="flex flex-col gap-1 p-3">
      {NAV.map((item) => {
        const Icon = item.icon
        const active = view === item.key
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
                {/* نوار کوچک گرادیانی + نام سازمان */}
                <span className="block h-1 w-10 rounded-full bg-white/50" aria-hidden />
                <SheetTitle className="mt-3 text-base font-bold text-white">{org.name}</SheetTitle>
                <p className="mt-1 text-xs text-white/80">{ORG_ROLES[org.role]}</p>
              </div>
              <div className="mt-2">{nav}</div>
            </SheetContent>
          </Sheet>

          {/* لوگوی کارا */}
          <Link href="/" className="flex items-center gap-2" aria-label="صفحه اصلی کارا">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg gradient-brand text-base font-black text-white glow-brand">ک</span>
            <span className="hidden font-bold sm:inline">{org.name}</span>
          </Link>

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
            {/* نشان پلن اشتراک */}
            {org.subscription ? (
              <Badge variant="outline" className="hidden gap-1.5 sm:inline-flex">
                پلن {org.subscription.planName}
                <span aria-hidden>·</span>
                {SUB_STATUS[org.subscription.status] ?? org.subscription.status}
              </Badge>
            ) : null}
            {/* موجودی کیف پول — سبز زمردی نرم */}
            <Badge
              variant="outline"
              className="gap-1.5 border-emerald-500/30 bg-emerald-500/10 font-medium text-emerald-700 dark:text-emerald-400"
            >
              <Wallet className="h-3 w-3" />
              {formatToman(org.walletBalance)} تومان
            </Badge>
            <NotificationsBell />
            <ThemeToggle />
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
        <aside className="hidden w-60 shrink-0 border-e bg-background/60 backdrop-blur lg:block dark:bg-card/40">
          <div className="sticky top-14">
            {/* کارت کوچک اطلاعات سازمان */}
            <div className="mx-3 mt-4 rounded-xl border bg-card/70 p-3">
              <div className="flex items-center gap-2.5">
                <span className="h-9 w-1 rounded-full gradient-brand shrink-0" aria-hidden />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{org.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{ORG_ROLES[org.role]}</p>
                </div>
              </div>
            </div>
            {nav}
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 p-3 sm:p-4 md:p-6">
            {view === 'dashboard' ? <DashboardView me={me} onNavigate={(v) => go(v)} /> : null}
            {view === 'customers' ? <CustomersView focusCustomerId={focus?.type === 'customer' ? focus.id : null} onFocusConsumed={() => setFocus(null)} /> : null}
            {view === 'invoices' ? <InvoicesView me={me} onRefreshMe={onRefreshMe} focusInvoiceId={focus?.type === 'invoice' ? focus.id : null} onFocusConsumed={() => setFocus(null)} /> : null}
            {view === 'cheques' ? <ChequesView me={me} /> : null}
            {view === 'automation' ? <AutomationView me={me} /> : null}
            {view === 'reports' ? <ReportsView me={me} /> : null}
            {view === 'wallet' ? <WalletView me={me} onRefreshMe={onRefreshMe} /> : null}
            {view === 'subscription' ? <SubscriptionView me={me} onRefreshMe={onRefreshMe} onNavigate={(v) => go(v)} /> : null}
            {view === 'affiliate' ? <AffiliateView /> : null}
            {view === 'team' ? <TeamView me={me} /> : null}
            {view === 'tickets' ? <TicketsView scope="org" focusTicketId={focus?.type === 'ticket' ? focus.id : null} onFocusConsumed={() => setFocus(null)} /> : null}
            {view === 'settings' ? <SettingsView me={me} onRefreshMe={onRefreshMe} onLogout={onLogout} /> : null}
          </div>

          <footer className="mt-auto border-t bg-background/60 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-xs text-muted-foreground backdrop-blur dark:bg-card/40">
            کارا — پلتفرم اداره مجازی کسب‌وکار (نسخه ۵.۰) · پیامک، درگاه و مؤدیان در این محیط شبیه‌سازی شده‌اند
          </footer>
        </main>
      </div>

      {/* پالت فرمان — باز شدن با Ctrl+K از هدر یا میان‌بر کیبورد؛ جستجوی زنده سراسری */}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onNavigate={(v) => go(v)}
        onOpenRecord={openRecord}
        onLogout={onLogout}
      />

      {/* دستیار مکالمه‌ای — دکمه شناور (دلتا ۵.۰-۶) */}
      <AssistantChat />
    </div>
  )
}
