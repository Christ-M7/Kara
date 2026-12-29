import type { NextConfig } from "next";

// فاز P2 (نسخهٔ ۴۶.۰): فشرده‌سازی صریح در سرور عملیاتی (standalone) — پیش‌فرض
// Next فعال است اما صریح‌شدن، سرعت انتقال پاسخ‌های JSON سنگین فارسی را تضمین
// می‌کند؛ لایهٔ گیت‌وی (Caddyfile) هم encode دارد تا در توسعه و استقرار پشت
// گیت‌وی، HTML/JSON هرگز فشرده‌نشده جابجا نشود.
// poweredByHeader: false — پایان افشای فناوری بک‌اند در هدر X-Powered-By
// (سخت‌سازی امنیتی: نقشهٔ فناوری دشمن را ارزان نمی‌کنیم).
const isProd = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
  output: "standalone",
  compress: true,
  poweredByHeader: false,
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // بازرسی امنیتی (ضد هک): هدرهای دفاعی عمومی سراسری.
  // عمداً X-Frame-Options/CSP frame-ancestors سخت‌گیرانه ست نمی‌شود چون بستر
  // پیش‌نمایش، برنامه را در iframe کراس‌سایت جاسازی می‌کند؛ CSP nonce-محور
  // کامل در فاز استقرار عملیاتی (گیت‌وی مخصوص دامنهٔ عملیات) اعمال می‌شود.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          // روی HTTP بی‌اثر است و روی HTTPS اعمال می‌شود — برای استقرار عملیاتی آماده
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
      // مسیرهای API — کش مرورگری نداشته باشند
      {
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }],
      },
      // فاز P2: استاتیک‌های نسخه‌دار Next (چانک‌های هش‌محتوایی) — کش immutable
      // یک‌ساله فقط در production؛ در توسعه کش‌محوری HMR را می‌شکند چون نام
      // چانک dev محتوایی نیست، پس صریحاً فقط prod اعمال می‌شود.
      ...(isProd
        ? [
            {
              source: "/_next/static/:path*",
              headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
            },
          ]
        : []),
    ];
  },
};

export default nextConfig;
