// فاز P4 (نسخهٔ ۴۸.۰) — موتور محض آماده‌به‌استقرار: پایان «انتشار خاموش با رمز ضعیف»
//
// پاسخ به الزام تحویل عمومی: پیکربندی‌های خطرناک باید در لحظهٔ بوت production
// و نه در اولین حادثه کشف شوند. این ماژول تعریف «استقرار مجاز» را به تابع
// محض و آزمون‌پذیر تبدیل می‌کند و instrumentation در بوت آن را اجرا می‌کند.
//
// دو سطح پاسخ:
//  - blocker: استقرار با این وضعیت ممنوع است (بوت fail-fast می‌شود)
//  - advisory: ممنوع نیست اما باید پیش از تبلیغ عمومی برطرف شود (فقط هشدار)
//
// محض بودن: کل منطق روی شیء env تزریق‌شده کار می‌کند — scripts/p4-smoke.ts
// بدون فرایند واقعی همهٔ شاخه‌ها را راستی‌آزمایی می‌کند.

export interface ReadinessResult {
  ok: boolean
  blockers: string[]
  advisories: string[]
}

// مقادیر placeholder که هرگز نباید در production بمانند
const SECRET_PLACEHOLDERS = ['change-me', 'changeme', 'secret', 'placeholder', 'todo']

function isWeakSecret(secret: string): boolean {
  if (secret.length < 32) return true
  const lower = secret.toLowerCase()
  return SECRET_PLACEHOLDERS.some((p) => lower.includes(p))
}

export function deploymentReadiness(env: Record<string, string | undefined>): ReadinessResult {
  const blockers: string[] = []
  const advisories: string[] = []
  const isProduction = env.NODE_ENV === 'production'

  if (!isProduction) {
    // در توسعه/اسکلت هیچ گارد سختی نیست — استقرار واقعی نیست
    return { ok: true, blockers: [], advisories: [] }
  }

  // ─── بلاکرها ───
  const secret = env.AUTH_SECRET
  if (!secret || secret.trim() === '') {
    blockers.push('AUTH_SECRET تنظیم نشده — امضای نشست‌ها بدون کلید واقعی ممنوع است')
  } else if (isWeakSecret(secret)) {
    blockers.push('AUTH_SECRET ضعیف یا placeholder است — حداقل ۳۲ کاراکتر تصادفی الزامی است')
  }

  if (env.ENABLE_DEV_OTP === '1') {
    blockers.push('ENABLE_DEV_OTP=1 در production — نمایش کد ورود در پاسخ API پایان امنیت حساب‌هاست')
  }

  if (!env.DATABASE_URL || env.DATABASE_URL.trim() === '') {
    blockers.push('DATABASE_URL تنظیم نشده — مسیر دیتابیس الزامی است')
  }

  // ─── هشدارها ───
  // تعریف‌نشده هم معادل پیش‌فرض کد است (config.ts فالبک '09120000000' دارد)
  if ((env.SUPERADMIN_PHONES ?? '09120000000') === '09120000000') {
    advisories.push('SUPERADMIN_PHONES روی مقدار پیش‌فرض اسکلت است — پیش از تبلیغ عمومی شمارهٔ واقعی تنظیم شود')
  }
  const sms = env.SMS_ADAPTER ?? 'console'
  if (sms === 'console' || sms === 'mock') {
    advisories.push(`SMS_ADAPTER=${sms} — شبیه‌ساز پیامک؛ برای تولید کد واقعی OTP آداپتر عملیاتی (kavenegar/melipayamak) تنظیم شود`)
  }
  const moadian = env.MOADIAN_ADAPTER ?? 'mock'
  if (moadian === 'mock') {
    advisories.push('MOADIAN_ADAPTER=mock — اتصال واقعی مؤدیان با مجوز سازمان امور مالیاتی جایگزین شود')
  }
  const gateways = env.PAYMENT_GATEWAYS ?? ''
  if (gateways === '' || gateways.includes('behpardakht') || gateways.includes('zarinpal') || gateways.includes('idpay')) {
    advisories.push('PAYMENT_GATEWAYS روی شبیه‌سازهای اسکلت است — درگاه شاپرک واقعی پیش از پول واقعی الزامی است')
  }
  const cacheMax = env.KARA_CACHE_MAX ?? ''
  if (cacheMax !== '' && (Number.isNaN(Number(cacheMax)) || Number(cacheMax) <= 0)) {
    advisories.push('KARA_CACHE_MAX عددی مثبت نیست — سقف LRU کش به پیش‌فرض ۵۱۲ برمی‌گردد')
  }

  return { ok: blockers.length === 0, blockers, advisories }
}
