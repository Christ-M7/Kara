import { db } from '@/lib/db'

// نرخ مالیات بر ارزش افزوده: پارامتر قابل‌تنظیم با تاریخ اعمال (دلتا ۲.۱-۱)
// نرخ در قوانین بودجه سالانه تغییر می‌کند؛ هرگز در کد hard-code نمی‌شود.
// اگر پیکربندی هنوز seed نشده باشد، ورود و کل پلتفرم نباید قطع شود —
// فالبک ۱۰٪ (نرخ جاری قانون VAT ایران) با هشدار در لاگ برگردانده می‌شود.
const DEFAULT_VAT_RATE = 10

export async function getActiveTaxRate(): Promise<number> {
  const rate = await db.taxRate.findFirst({
    where: { effectiveFrom: { lte: new Date() } },
    orderBy: { effectiveFrom: 'desc' },
  })
  if (!rate) {
    console.warn('[tax] نرخ مالیات در دیتابیس پیکربندی نشده است؛ فالبک ۱۰٪ استفاده شد. `bun run db:seed` را اجرا کنید.')
    return DEFAULT_VAT_RATE
  }
  return rate.rate
}
