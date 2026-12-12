import { db } from '@/lib/db'

// ماژول اعلان‌های درون‌برنامه‌ای
// userId = null و orgId مشخص → اعلان برای همه اعضای سازمان
// userId مشخص → اعلان شخصی (مستقل از سازمان)

export type NotificationKind =
  | 'TOPUP_SUCCESS'
  | 'SUB_GRACE'
  | 'SUB_SUSPENDED'
  | 'SUB_RENEWED'
  | 'TICKET_REPLY'
  | 'COMMISSION_APPROVED'
  | 'TRANSFER_APPROVED'
  | 'WELCOME'
  | 'RECURRENCE_QUOTA' // دلتا ۵.۰-۱: اجرای فاکتور تکراری به دلیل سقف پلن انجام نشد
  | 'RECURRENCE_ERROR' // دلتا ۵.۰-۱: خطای پردازش برنامه تکراری
  | 'SMART_ALERT' // نسخه ۹.۰: عبور از آستانه یک قاعده هشدار هوشمند
  | 'WEEKLY_DIGEST' // نسخه ۱۵.۰: اعلان دورهای خلاصهٔ هفتگی هوشمند (زمان‌بند)

export async function notifyOrg(orgId: string, kind: NotificationKind, title: string, body: string) {
  try {
    await db.notification.create({ data: { orgId, userId: null, kind, title, body } })
  } catch (error) {
    console.error('[notify] ثبت اعلان سازمان ناموفق بود', error)
  }
}

export async function notifyUser(userId: string, kind: NotificationKind, title: string, body: string) {
  try {
    await db.notification.create({ data: { userId, orgId: null, kind, title, body } })
  } catch (error) {
    console.error('[notify] ثبت اعلان کاربر ناموفق بود', error)
  }
}

// اعلان برای همه اعضای سازمان — یک رکوردِ orgId-only؛ خواندن سمت API بر اساس عضویت فیلتر می‌شود
export async function notifyOrgMembers(orgId: string, kind: NotificationKind, title: string, body: string) {
  await notifyOrg(orgId, kind, title, body)
}
