import type { Metadata, Viewport } from "next";
import "@fontsource/vazirmatn/400.css";
import "@fontsource/vazirmatn/500.css";
import "@fontsource/vazirmatn/700.css";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: "کارا — پلتفرم اداره مجازی کسب‌وکار",
  description:
    "اداره مجازی کسب‌وکار کوچک: CRM، فاکتور با اتصال مؤدیان، کیف پول سازمانی، همکاری در فروش و پنل ادمین RBAC — نسخه ۲.۱",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "کارا",
    statusBarStyle: "default",
  },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icon.svg" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#18181b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <body className="antialiased bg-background text-foreground">
        {children}
        <Toaster position="bottom-center" richColors />
      </body>
    </html>
  );
}
