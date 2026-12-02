import type { Metadata, Viewport } from "next";
import "@fontsource/vazirmatn/400.css";
import "@fontsource/vazirmatn/500.css";
import "@fontsource/vazirmatn/700.css";
import "@fontsource/vazirmatn/800.css";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/kara/shell/ThemeProvider";
import { PwaRegister } from "@/components/kara/shell/PwaRegister";

export const metadata: Metadata = {
  title: "کارا — پلتفرم اداره مجازی کسب‌وکار",
  description:
    "اداره مجازی کسب‌وکار کوچک با دستیار هوشمند: CRM، فاکتور با اتصال مؤدیان، کیف پول سازمانی، تحلیل هوشمند و پنل ادمین RBAC — نسخه ۳.۰",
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
  themeColor: "#8b5cf6",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <body className="antialiased bg-background text-foreground">
        <ThemeProvider>{children}</ThemeProvider>
        <PwaRegister />
        <Toaster position="bottom-center" richColors />
      </body>
    </html>
  );
}
