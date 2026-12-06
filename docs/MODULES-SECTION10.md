## ۱۰. تیکت پشتیبانی

- دو scope: سازمانی (`orgId`) و شخصی؛ اولویت کم/عادی/زیاد.
- پاسخ ادمین (SUPERADMIN/SUPPORT) → وضعیت `ANSWERED`؛ پاسخ کاربر → `OPEN`؛ هر طرف می‌تواند ببندد؛ تیکت بسته پیام نمی‌پذیرد (409).
- اعلان دوطرفه پاسخ‌ها.

**API**: `GET/POST /api/tickets` · `GET/POST/PATCH /api/tickets/[id]`
