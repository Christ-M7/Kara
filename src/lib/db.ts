import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

// دلتا ۳.۵ (اصلاح ریشه‌ای از استرس‌تست موازی):
// Prisma + SQLite با استخر چندکانکشن، زیر تراکنش‌های تعاملی موازی با
// SQLITE_BUSY و Timeout (P1008 «Socket timeout») فرو می‌ریزد — ۱۰ تراکنش
// موازی با استخر پیش‌فرض ۱/۱۰ موفق می‌شود و با connection_limit=1 به‌صورت
// سریال‌شده ۱۰/۱۰ در ~۱۲ms پاسخ می‌دهد.
//
// نکته محیطی: اسکریپت boot سندباکس، DATABASE_URL را بدون پارامترها در
// محیط سیستم export می‌کند و .env را نیز بازنویسی می‌کند؛ یعنی پارامترهای
// connection_limit در .env نادیده گرفته می‌شوند. بنابراین مقدار نهایی URL
// اینجا در سطح کد تقویت می‌شود — مستقل از نحوه تزریق متغیر محیطی.
function resolveDatabaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL
  if (!raw) return undefined
  // اگر قبلاً پارامترگذاری شده، همان را بی‌دستکاری نگه می‌داریم
  if (raw.includes('connection_limit')) return undefined
  const sep = raw.includes('?') ? '&' : '?'
  return `${raw}${sep}connection_limit=1&pool_timeout=30`
}

function createClient(): PrismaClient {
  const url = resolveDatabaseUrl()
  if (url) return new PrismaClient({ datasources: { db: { url } } })
  return new PrismaClient()
}

export const db = globalForPrisma.prisma ?? createClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
