# وضعیت همگام‌سازی مخزن کارا (نسخهٔ ۲۰.۰)

**مرجع محتوا: مخزن محلی** — کامیت `cf2daa3` روی شاخهٔ `main` (کارخانهٔ اصلی توسعه).
این مخزن GitHub در محیط اجرای فعلی به‌دلیل نبود اعتبارنامهٔ push از طریق API همگام می‌شود و هر بچ یک کامیت مستقل خودبسنده است.

## وضعیت نهایی محلی (راستی‌آزمایی‌شده در سندباکس تازه)

- هارنس سرتاسری: **۸۵۳ چک در ۴۶ مجموعه (S1 تا S46) — پاس کامل**
- دود-تست نسخهٔ ۲۰: **۵۷ چک — پاس کامل** (v19: ۵۵، v18: ۴۲، v17: ۸۴ — پاس)
- `tsc --noEmit` و `eslint` — بدون خطا
- راستی‌آزمایی مرورگری تازه: ورود OTP، ساخت سازمان، داشبورد با کارت‌ها، چارت‌ساز هوشمند با دستور «نظم پرداخت مشتریان» → نمای `payment_punctuality` — **صفر خطای کنسول**

## باگ‌های شناسایی و رفع‌شده در v20.0

۱. ورودی‌های نسل دوازدهم مشاور (ticket/custProfit/counterparty/dso) از v19 به AdvisorPanel وصل نشده بودند — چهار قاعدهٔ v19 نخستین‌بار در UI فعال شدند + آیکون‌های جاماندهٔ قواعد v18/v19 تکمیل شد.
۲. آغاز زنجیرهٔ نسل دهم چارت‌ساز با `if` مستقل بود؛ درج کلیدواژه‌های نسل سیزدهم در رأس زنجیره با پیوند `else if` اصلاح شد (الگوی clobbered در دود-تست پیش از کامیت گرفته شد).
۳. هر دو نوع هشدار `_LT` جدید (ONTIME_SHARE_LT / STABILITY_SCORE_LT) از ابتدا به خانوادهٔ آستانهٔ زیرین `shouldFire` پیوستند — پیشگیری از تکرار الگوی خطای HEALTH_SCORE_LT نسخهٔ ۱۸.

## فایل‌های رسیده به GitHub (خودبسنده)

- بچ نسل دوازدهم (جلسهٔ پیش): `src/lib/ticket.ts` · `src/lib/custprofit.ts` · `src/lib/counterparty.ts` · `src/lib/dso.ts`
- بچ ۱ نسل سیزدهم (کامیت `138cc96`): `src/lib/punctuality.ts` · `src/lib/discount.ts` · `src/lib/stability.ts` · `src/lib/baddebt.ts`
- بچ ۲ هستهٔ هشدار (کامیت `d129bfc`): `src/lib/smart.ts` (خانوادهٔ آستانهٔ زیرین) · `src/lib/alerts.ts` (۴ نوع هشدار نسل سیزدهم با متریک‌های زمان‌بند)

## در انتظار همگام‌سازی (کامل در مخزن محلی موجودند)

`src/lib/types.ts` · `src/lib/advisor.ts` (اتاق تصمیم ۳۱ قاعده) · `src/app/api/reports/charts/route.ts` · `src/app/api/charts/ai/route.ts` (۵۳ نما) · `src/app/api/charts/insight/route.ts` · `src/components/kara/charts/SmartCharts.tsx` · `src/components/kara/views/DashboardView.tsx` · `src/components/kara/views/AlertRulesSection.tsx` · `src/components/kara/shell/AppShell.tsx` (فوتر v20) · `src/components/kara/advisor/AdvisorPanel.tsx` · `src/components/kara/charts/kit.tsx` · `scripts/kara-harness.ts` (S46) · `scripts/v20-smoke.ts` · `scripts/v19-smoke.ts` · `README.md` · `docs/MODULES.md` · `docs/ARCHITECTURE.md` و فایل‌های فاصلهٔ نسخه‌های ۱۷/۱۸ (۱۷ فایل UI و اسکریپت)

**راه استاندارد همگام‌سازی کامل**: از محیط دارای اعتبارنامه، `git push origin main` روی مخزن محلی (ریموت `origin = https://github.com/Christ-M7/Kara.git`) اجرا شود — محتوای محلی مرجع است و تاریخچهٔ محلی در ادغام نهایی authoritative است.
