// پیکربندی مرکزی — مقادیر حساس از متغیر محیطی خوانده می‌شوند
export const SUPERADMIN_PHONES = (process.env.SUPERADMIN_PHONES ?? '09120000000')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

// سقف پرداخت درگاه: منبع واحد مشترک سرور/کلاینت
import { WALLET_TOPUP_CAP } from './wallet-cap'
export { WALLET_TOPUP_CAP }

// در محیط آزمایشی کد OTP در پاسخ نمایش داده می‌شود (جایگزین پیامک واقعی)
export const DEV_SHOW_OTP = process.env.NODE_ENV !== 'production'

export const PERIOD_DAYS = 30
export const GRACE_DAYS = 7

export const OTP_TTL_SEC = 120
export const OTP_MAX_ATTEMPTS = 5

// ماژول همکاری در فروش — نرخ پورسانت (درصد از اولین شارژ اشتراک پولی)
export const AFFILIATE_COMMISSION_PCT = 20
