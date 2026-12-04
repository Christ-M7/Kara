import { handle, jsonOk } from '@/lib/api'
import { db } from '@/lib/db'

// Endpoint سلامت برای مانیتورینگ/آپ‌تایم — بدون احراز هویت، بدون داده حساس.
// بررسی اتصال دیتابیس با کوئری سبک؛ نسخه و عمر فرایند گزارش می‌شود.
const BOOT_TS = Date.now()

export async function GET() {
  return handle(async () => {
    let dbOk = false
    try {
      await db.$queryRaw`SELECT 1`
      dbOk = true
    } catch {
      dbOk = false
    }
    return jsonOk({
      ok: dbOk,
      db: dbOk,
      version: process.env.npm_package_version ?? null,
      uptimeSec: Math.floor((Date.now() - BOOT_TS) / 1000),
      timestamp: new Date().toISOString(),
    })
  })
}
