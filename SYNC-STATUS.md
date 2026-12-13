# وضعیت همگام‌سازی مخزن کارا (نسخهٔ ۱۹.۰)

**مرجع محتوا: مخزن محلی** — کامیت `f22efb2` روی شاخهٔ `main` (کارخانهٔ اصلی توسعه).
این مخزن GitHub در محیط اجرای فعلی به‌دلیل نبود اعتبارنامهٔ push (بدون `git push`/SSH/توکن) از طریق API همگام می‌شود و فقط بخش خودبسندهٔ نسل دوازدهم در این مرحله بارگذاری شده است.

## وضعیت نهایی محلی

- هارنس سرتاسری: **۷۸۲ چک در ۴۵ مجموعه (S1 تا S45) — پاس کامل**
- دود-تست نسخه‌ها: v19 (۵۵)، v18 (۴۲)، v17 (۸۴) — همه پاس
- `tsc --noEmit` و `eslint` — بدون خطا
- راستی‌آزمایی مرورگری: ورود OTP، ساخت سازمان، مشتری، فاکتور با صدور و پرداخت، ثبت هزینه،
  کارت‌های نسل دوازدهم با دادهٔ واقعی (حاشیهٔ وزن‌دار ۷۱٪)، چارت‌ساز هوشمند، موبایل ۳۹۰px،
  حالت تاریک و فوتر نسخهٔ ۱۹ — **صفر خطای کنسول**

## فایل‌های نسل دوازدهم که در این مرحله به GitHub رسیده‌اند (خودبسنده و مستقل)

- `src/lib/ticket.ts` — آناتومی فاکتور (میانگین/میانه + تجزیهٔ جبری اثر تعداد × قیمت)
- `src/lib/custprofit.ts` — سودآوری مشتریان (تخصیص تناسبی هزینه + زیان‌ده‌ها)
- `src/lib/counterparty.ts` — مواجههٔ طرف‌حساب‌ها (چک در دست هر طرف)
- `src/lib/dso.ts` — دورهٔ وصول مطالبات (DSO + اثربخشی وصول)

## فایل‌های در انتظار همگام‌سازی (کامل در مخزن محلی موجودند)

`src/lib/types.ts` · `src/app/api/reports/charts/route.ts` · `src/app/api/charts/ai/route.ts` ·
`src/app/api/charts/insight/route.ts` · `src/lib/advisor.ts` · `src/lib/alerts.ts` ·
`src/components/kara/charts/SmartCharts.tsx` · `src/components/kara/views/DashboardView.tsx` ·
`src/components/kara/views/AlertRulesSection.tsx` · `src/components/kara/shell/AppShell.tsx` ·
`scripts/kara-harness.ts` (S45) · `scripts/v19-smoke.ts` · `README.md` · `docs/MODULES.md` ·
`docs/ARCHITECTURE.md` و ۱۷ فایل UI/اسکریپت دیگر باقی‌مانده از واخت نسخه‌های ۱۷/۱۸.

**راه استاندارد همگام‌سازی کامل**: از محیط دارای اعتبارنامه، `git push origin main` روی مخزن محلی
(ریموت `origin = https://github.com/Christ-M7/Kara.git`) اجرا شود — محتوای محلی مرجع است.
