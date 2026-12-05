// برچسب‌های فارسی وضعیت‌ها و نقش‌ها

export const INVOICE_STATUS: Record<string, string> = {
  QUOTE: 'پیشفاکتور',
  DRAFT: 'پیش‌نویس',
  ISSUED: 'صادرشده',
  SENT: 'ارسال به مؤدیان',
  PAID: 'پرداخت‌شده',
  CANCELED: 'ابطال‌شده',
}

export const TXN_STATUS: Record<string, string> = {
  PENDING: 'در انتظار پرداخت',
  PENDING_APPROVAL: 'در انتظار تایید مالی',
  SUCCESS: 'موفق',
  FAILED: 'ناموفق',
}

export const TXN_KIND: Record<string, string> = {
  TOPUP_GATEWAY: 'شارژ درگاه',
  TOPUP_TRANSFER: 'حواله بانکی',
  CHARGE_SUBSCRIPTION: 'کسر اشتراک',
  CUSTOMER_PAYMENT: 'پرداخت مشتری',
  REFUND: 'بازگشت وجه',
}

export const ORG_ROLES: Record<string, string> = {
  OWNER: 'مالک',
  ADMIN: 'مدیر',
  ACCOUNTANT: 'حسابدار',
  OPERATOR: 'اپراتور',
  VIEWER: 'مشاهده‌گر',
}

export const SYSTEM_ROLES: Record<string, string> = {
  NONE: 'کاربر عادی',
  SUPERADMIN: 'ابرادمین',
  FINANCE: 'مدیر مالی',
  SUPPORT: 'پشتیبانی',
  CONTENT: 'مدیر محتوا',
  AUDITOR: 'ممیز',
}

export const SUB_STATUS: Record<string, string> = {
  ACTIVE: 'فعال',
  GRACE: 'دوره مهلت',
  SUSPENDED: 'تعلیق‌شده',
  CANCELED: 'لغوشده',
}

export const TICKET_STATUS: Record<string, string> = {
  OPEN: 'باز',
  ANSWERED: 'پاسخ داده‌شده',
  CLOSED: 'بسته',
}

export const TICKET_PRIORITY: Record<string, string> = {
  LOW: 'کم',
  NORMAL: 'عادی',
  HIGH: 'زیاد',
}

export const MEMBER_STATUS: Record<string, string> = {
  ACTIVE: 'فعال',
  INVITED: 'دعوت‌شده (هنوز وارد نشده)',
  REMOVED: 'حذف‌شده',
}

// ─── دلتا ۵.۰: برچسب‌های اتوماسیون و نقدینگی ───

export const CHEQUE_STATUS: Record<string, string> = {
  IN_HAND: 'در دست',
  CLEARED: 'وصول‌شده',
  BOUNCED: 'برگشتی',
  CANCELED: 'ابطال‌شده',
}

export const CHEQUE_DIRECTION: Record<string, string> = {
  RECEIVED: 'دریافتی',
  ISSUED: 'پرداختنی',
}

export const EXPENSE_CATEGORY: Record<string, string> = {
  RENT: 'اجاره',
  SALARY: 'حقوق و دستمزد',
  UTILITY: 'آب، برق، گاز و مخابرات',
  MARKETING: 'بازاریابی و تبلیغات',
  TAX: 'مالیات و عوارض',
  EQUIPMENT: 'تجهیزات و ملزومات',
  OTHER: 'سایر',
}

export const RECURRENCE_FREQUENCY: Record<string, string> = {
  WEEKLY: 'هفتگی',
  MONTHLY: 'ماهانه',
}

// روزهای هفته کاری ایران — شنبه تا جمعه
export const WEEKDAYS_FA: Record<number, string> = {
  0: 'شنبه',
  1: 'یکشنبه',
  2: 'دوشنبه',
  3: 'سه‌شنبه',
  4: 'چهارشنبه',
  5: 'پنجشنبه',
  6: 'جمعه',
}

export const RECURRENCE_LAST_STATUS: Record<string, string> = {
  OK: 'اجرای موفق',
  QUOTA_EXCEEDED: 'سقف پلن تکمیل',
  ERROR: 'خطای اجرا',
  ENDED: 'پایان دوره',
}

export function featureLabel(key: string, value: string): string {
  const n = Number(value)
  if (key === 'maxUsers') return n === -1 ? 'کاربران نامحدود' : `حداکثر ${n.toLocaleString('fa-IR')} کاربر`
  if (key === 'maxInvoicesPerMonth') return n === -1 ? 'فاکتور نامحدود' : `${n.toLocaleString('fa-IR')} فاکتور در ماه`
  if (key === 'maxCatalogItems') return n === -1 ? 'کاتالوگ نامحدود' : `کاتالوگ تا ${n.toLocaleString('fa-IR')} قلم`
  if (key === 'moadian') return value === 'included' ? 'اتصال به سامانه مؤدیان' : 'بدون اتصال به مؤدیان'
  return `${key}: ${value}`
}

// نسخه برای مقدارهای تجزیه‌شده از entitlements (null = نامحدود)
export function featureValueLabel(key: string, value: number | string | null): string {
  if (key === 'maxUsers') {
    return value === null || value === -1 ? 'کاربران نامحدود' : `حداکثر ${Number(value).toLocaleString('fa-IR')} کاربر`
  }
  if (key === 'maxInvoicesPerMonth') {
    return value === null || value === -1
      ? 'فاکتور نامحدود در ماه'
      : `تا ${Number(value).toLocaleString('fa-IR')} فاکتور در ماه`
  }
  if (key === 'maxCatalogItems') {
    return value === null || value === -1
      ? 'کاتالوگ نامحدود'
      : `کاتالوگ تا ${Number(value).toLocaleString('fa-IR')} قلم`
  }
  if (key === 'moadian') return value === 'included' ? 'اتصال به سامانه مؤدیان' : 'بدون اتصال به مؤدیان'
  return `${key}: ${String(value)}`
}
