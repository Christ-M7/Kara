'use client'

/*
  پالت فرمان کارا (Ctrl+K) — جستجوی سراسری زنده، ناوبری سریع و عملیات سیستم (دلتا ۳.۰-۱)
  جستجو با debounce ۳۰۰ms روی /api/search اجرا می‌شود و نتایج مشتری/فاکتور/تیکت را
  به‌صورت گروه‌بندی‌شده نشان می‌دهد؛ انتخاب نتیجه → ناوبری به نما + باز شدن رکورد.
  زبان بصری «آرورا»: پالت بنفش/فوشیا · کاملاً فارسی و RTL
  منطق میان‌بر کیبورد در پوسته‌ها (AppShell/AdminShell) مدیریت می‌شود؛ این فایل فقط UI است.
*/

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import {
  BadgeCheck,
  FilePlus2,
  FileText,
  Gift,
  LayoutDashboard,
  LifeBuoy,
  Loader2,
  LogOut,
  Moon,
  Search,
  Settings,
  Sun,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { api } from '@/lib/client/api'
import { type SearchResult } from '@/app/api/search/route'

export type CommandAction = { key: string; label: string; icon: LucideIcon }

type CommandPaletteProps = {
  open: boolean
  onOpenChange: (o: boolean) => void
  onNavigate: (view: string) => void
  /** باز کردن مستقیم یک رکورد یافت‌شده از جستجوی سراسری */
  onOpenRecord?: (type: SearchResult['type'], id: string, view: string) => void
  onLogout?: () => void
  /** جایگزین گروه «ناوبری» — پوسته ادمین نماهای خودش را پاس می‌دهد */
  navItems?: CommandAction[]
  /** جایگزین گروه «اقدام سریع» — آرایه خالی یعنی این گروه نمایش داده نشود */
  quickItems?: CommandAction[]
  /** جستجوی زنده سراسری — فقط در پوسته سازمانی معنادار است (ادمین بدون سازمان false) */
  enableSearch?: boolean
}

// گروه پیش‌فرض «ناوبری» — ۹ نمای اصلی پنل سازمانی
const DEFAULT_NAV: CommandAction[] = [
  { key: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
  { key: 'customers', label: 'مشتریان', icon: Users },
  { key: 'invoices', label: 'فاکتورها', icon: FileText },
  { key: 'wallet', label: 'کیف پول', icon: Wallet },
  { key: 'subscription', label: 'اشتراک', icon: BadgeCheck },
  { key: 'affiliate', label: 'همکاری در فروش', icon: Gift },
  { key: 'team', label: 'تیم', icon: UserPlus },
  { key: 'tickets', label: 'تیکت‌ها', icon: LifeBuoy },
  { key: 'settings', label: 'تنظیمات', icon: Settings },
]

// گروه پیش‌فرض «اقدام سریع» — پرکاربردترین مسیرها با یک کلید
const DEFAULT_QUICK: CommandAction[] = [
  { key: 'customers', label: 'ثبت مشتری جدید', icon: UserPlus },
  { key: 'invoices', label: 'صدور فاکتور', icon: FilePlus2 },
  { key: 'wallet', label: 'شارژ کیف پول', icon: Wallet },
  { key: 'subscription', label: 'مشاهده پلن‌ها', icon: BadgeCheck },
]

// آیکون و برچسب هر نوع نتیجه
const RESULT_META: Record<SearchResult['type'], { icon: LucideIcon; view: string; label: string }> = {
  customer: { icon: Users, view: 'customers', label: 'مشتری' },
  invoice: { icon: FileText, view: 'invoices', label: 'فاکتور' },
  ticket: { icon: LifeBuoy, view: 'tickets', label: 'تیکت' },
}

// استایل مشترک کلیدهای راهنمای پایین پالت
const KBD =
  'inline-flex h-5 min-w-5 items-center justify-center rounded-md border bg-muted px-1 font-mono text-[10px] font-medium text-muted-foreground'

// پالت فرمان — cmdk با جستجوی زنده سراسری + سه گروه ثابت
export function CommandPalette({
  open,
  onOpenChange,
  onNavigate,
  onOpenRecord,
  onLogout,
  navItems = DEFAULT_NAV,
  quickItems = DEFAULT_QUICK,
  enableSearch = true,
}: CommandPaletteProps) {
  const { resolvedTheme, setTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  // ─── جستجوی زنده سراسری ───
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState(false)
  const seqRef = useRef(0)

  // debounce ۳۰۰ms + گارد ترتیب: پاسخ کهنه هرگز جایگزین پاسخ تازه نمی‌شود
  useEffect(() => {
    const trimmed = query.trim()
    if (!enableSearch || trimmed.length < 2) {
      setResults(null)
      setSearchError(false)
      setSearching(false)
      return
    }
    const seq = ++seqRef.current
    setSearching(true)
    const timer = setTimeout(async () => {
      try {
        const data = await api.get<{ results: SearchResult[] }>(`/api/search?q=${encodeURIComponent(trimmed)}`)
        if (seqRef.current === seq) {
          setResults(data.results)
          setSearchError(false)
        }
      } catch {
        if (seqRef.current === seq) {
          // خطای BAD_QUERY (کوئری خیلی کوتاه در نرمال‌سازی) را بی‌صدا می‌پذیریم
          setResults([])
          setSearchError(true)
        }
      } finally {
        if (seqRef.current === seq) setSearching(false)
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [query, enableSearch])

  // بستن پالت → پاک‌سازی وضعیت جستجو برای باز شدن بعدی تمیز
  useEffect(() => {
    if (!open) {
      setQuery('')
      setResults(null)
      setSearchError(false)
    }
  }, [open])

  const go = (key: string) => {
    onNavigate(key)
    onOpenChange(false)
  }

  // انتخاب نتیجه جستجو — ناوبری به نما و باز شدن رکورد (اگر پوسته پشتیبانی کند)
  const openResult = useCallback(
    (r: SearchResult) => {
      const meta = RESULT_META[r.type]
      if (onOpenRecord) {
        onOpenRecord(r.type, r.id, meta.view)
      } else {
        onNavigate(meta.view)
      }
      onOpenChange(false)
    },
    [onOpenRecord, onNavigate, onOpenChange],
  )

  const showResultsGroup = enableSearch && results !== null && results.length > 0
  const showNoResult = enableSearch && results !== null && results.length === 0 && query.trim().length >= 2

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="پالت فرمان کارا"
      description="جستجوی سراسری و اجرای سریع دستورها"
      className="sm:max-w-xl"
      /* فیلتر داخلی cmdk خاموش — نتایج زنده سمت سرور فیلتر شده‌اند
         و فیلتر fuzzy داخلی cmdk آیتم‌ها را از DOM حذف می‌کرد */
      commandProps={{ shouldFilter: false }}
    >
      <CommandInput
        placeholder={enableSearch ? "جستجوی مشتری، فاکتور، تیکت… یا دستور بدهید" : "ناوبری سریع نماهای پنل…"}
        value={query}
        onValueChange={setQuery}
      />
      <CommandList className="scroll-slim">
        {/* گروه نتایج زنده — فقط در پوسته سازمانی با کوئری ≥ ۲ نویسه */}
        {enableSearch && query.trim().length >= 2 ? (
          <>
            {searching && results === null ? (
              <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                در حال جستجو…
              </div>
            ) : null}
            {showNoResult && !searching ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                {searchError ? 'جستجو ناموفق بود؛ دوباره تلاش کنید' : `نتیجه‌ای برای «${query.trim()}» یافت نشد`}
              </div>
            ) : null}
            {showResultsGroup ? (
              /* forceMount: نتایج زنده سمت سرور فیلتر شده‌اند و باید مستقل از فیلتر داخلی cmdk همیشه رندر شوند */
              <CommandGroup heading={`${results!.length.toLocaleString('fa-IR')} نتیجه جستجو`} forceMount>
                {results!.map((r) => {
                  const meta = RESULT_META[r.type]
                  const Icon = meta.icon
                  return (
                    <CommandItem key={`${r.type}-${r.id}`} forceMount className="rounded-lg gap-2.5" onSelect={() => openResult(r)}>
                      <Icon className="h-4 w-4 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{r.title}</p>
                        <p className="truncate text-xs text-muted-foreground">{r.subtitle}</p>
                      </div>
                      <span className="ms-auto shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{meta.label}</span>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ) : null}
            <CommandSeparator />
          </>
        ) : null}

        {/* گروه ناوبری — نماهای اصلی */}
        <CommandGroup heading="ناوبری">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <CommandItem key={item.key} className="rounded-lg gap-2.5" onSelect={() => go(item.key)}>
                <Icon className="h-4 w-4 text-primary" />
                {item.label}
              </CommandItem>
            )
          })}
        </CommandGroup>

        {/* گروه اقدام سریع — فقط وقتی حداقل یک اقدام وجود داشته باشد */}
        {quickItems.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="اقدام سریع">
              {quickItems.map((item) => {
                const Icon = item.icon
                return (
                  <CommandItem key={item.key} className="rounded-lg gap-2.5" onSelect={() => go(item.key)}>
                    <Icon className="h-4 w-4 text-primary" />
                    {item.label}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </>
        ) : null}

        {/* گروه سیستم — تم و خروج */}
        <CommandSeparator />
        <CommandGroup heading="سیستم">
          {/* تغییر تم مستقیماً در همین آیتم انجام می‌شود */}
          <CommandItem
            className="rounded-lg gap-2.5"
            onSelect={() => {
              setTheme(isDark ? 'light' : 'dark')
              onOpenChange(false)
            }}
          >
            {isDark ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4 text-primary" />}
            تغییر تم روشن/تاریک
          </CommandItem>
          {onLogout ? (
            <CommandItem
              className="rounded-lg gap-2.5 text-rose-600 dark:text-rose-400"
              onSelect={() => {
                onOpenChange(false)
                onLogout()
              }}
            >
              <LogOut className="h-4 w-4" />
              خروج از حساب
            </CommandItem>
          ) : null}
        </CommandGroup>
      </CommandList>

      {/* ردیف راهنمای کلیدها */}
      <div className="flex items-center justify-center gap-3 border-t px-4 py-2.5 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <kbd className={KBD}>↑↓</kbd> حرکت
        </span>
        <span aria-hidden className="opacity-50">
          ·
        </span>
        <span className="flex items-center gap-1.5">
          <kbd className={KBD}>Enter</kbd> انتخاب
        </span>
        <span aria-hidden className="opacity-50">
          ·
        </span>
        <span className="flex items-center gap-1.5">
          <kbd className={KBD}>Esc</kbd> بستن
        </span>
        <span aria-hidden className="opacity-50">
          ·
        </span>
        {enableSearch ? (
          <span className="flex items-center gap-1.5">
            <Search className="h-3 w-3" aria-hidden />
            جستجوی زنده از ۲ نویسه
          </span>
        ) : null}
      </div>
    </CommandDialog>
  )
}
