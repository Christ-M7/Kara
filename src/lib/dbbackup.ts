/*
  فاز P5 (نسخهٔ ۴۹.۰) — پایداری عملیاتی: پشتیبان‌گیری گرم دیتابیس و گردش نگهداشت
  چرا: راهنمای استقرار (docs/DEPLOYMENT.md بخش ۷) پشتیبان‌گیری را دستی مستند کرده
  بود اما هیچ موتور عملیاتی‌ای وجود نداشت — «پشتیبان آزمون‌نشده، پشتیبان نیست».
  این ماژول پشتیبان‌گیری گرم (بدون توقف سرویس)، اعتبارسنجی ساختاری خروجی و
  گردش نگهداشت چرخشی را سمت سرور و به‌صورت زمان‌بندشده فراهم می‌کند.

  لایهٔ محض (قابل آزمون مستقیم، بدون دیتابیس و فایل‌سیستم):
   - backupFileName       نام فایل استاندارد پشتیبان
   - isValidBackupFile     شناسایی فایل پشتیبان محصول (پایان حذف ناخواستهٔ فایل بیگانه)
   - selectBackupsToDelete ریاضیات گردش نگهداشت (جدیدترین‌ها می‌مانند)
   - escapeSqlPath         گوارشِ مسیر در رشتهٔ SQL (پایان تزریق مسیر با کوتیشن)
  لایهٔ عملیاتی (روی اتصال زندهٔ Prisma):
   - resolveMainDbFile     مسیر واقعی فایل دیتابیس از PRAGMA database_list
   - runHotBackup          checkpoint + VACUUM INTO + quick_check خروجی + گردش
   - verifyBackupFile      بازکردن پشتیبان به‌صورت ATTACH و quick_check
   - listBackups           فهرست پشتیبان‌ها با حجم و زمان
   - backupHealthSnapshot  شمارندهٔ شکست‌ها برای /api/health

  نکتهٔ هم‌زمانی: گارد درون‌فرایندی روی globalThis — دو پشتیبان موازی هرگز
  شکل نمی‌گیرد (دومی بلافاصله پاس شکست می‌گیرد). با connection_limit=1 اثر
  VACUUM INTO روی ترافیک عادی محدود به یک پنجرهٔ کوتاه است؛ به همین دلیل
  زمان‌بندی شبانه (ساعت کم‌بار) در scheduler.ts انتخاب شده است.
*/
import { mkdirSync, readdirSync, statSync, unlinkSync, existsSync } from 'node:fs'
import path from 'node:path'
import { db } from '@/lib/db'
import { logAudit } from '@/lib/audit'

// گردش نگهداشت پیش‌فرض — هم‌قرارداد بخش ۷ DEPLOYMENT.md («نگهداشت ۷ روز چرخشی»)
export const BACKUP_RETENTION_DEFAULT = 7
// پیشوند و پسوند فایل پشتیبان محصول — پایهٔ شناسایی امن برای گردش
export const BACKUP_PREFIX = 'kara-'
export const BACKUP_SUFFIX = '.db'

/** نام فایل استاندارد پشتیبان — kara-YYYYMMDD-HHMMSS.db (UTC؛ مرتب‌سازی لغت‌به‌لغت = زمانی) */
export function backupFileName(now: Date = new Date()): string {
  const p = (n: number, w = 2): string => String(Math.floor(n)).padStart(w, '0')
  const y = now.getUTCFullYear()
  const mo = p(now.getUTCMonth() + 1)
  const d = p(now.getUTCDate())
  const h = p(now.getUTCHours())
  const mi = p(now.getUTCMinutes())
  const s = p(now.getUTCSeconds())
  return `${BACKUP_PREFIX}${y}${mo}${d}-${h}${mi}${s}${BACKUP_SUFFIX}`
}

/** شناسایی فایل پشتیبان محصول — گردش هرگز فایل بیگانهٔ هم‌پوشان را حذف نمی‌کند */
export function isValidBackupFile(name: string): boolean {
  if (!name.startsWith(BACKUP_PREFIX) || !name.endsWith(BACKUP_SUFFIX)) return false
  const stem = name.slice(BACKUP_PREFIX.length, name.length - BACKUP_SUFFIX.length)
  // YYYYMMDD-HHMMSS
  return /^\d{8}-\d{6}$/.test(stem)
}

/**
 * ریاضیات گردش نگهداشت — نام‌ها را نزولی (جدید→کهنه) می‌چیند و فقط فایل‌های
 * پشتیبانِ معتبرِ فراتر از سقف را برای حذف برمی‌گرداند؛ فایل‌های ناشناخته هرگز
 * انتخاب نمی‌شوند و تکراری‌ها (نام یکسان) یک‌بار حساب می‌شوند.
 */
export function selectBackupsToDelete(names: string[], keep: number, candidates?: string[]): string[] {
  const seen = new Set<string>()
  const valid = (candidates ?? names).filter((n) => {
    if (!isValidBackupFile(n) || seen.has(n)) return false
    seen.add(n)
    return true
  })
  valid.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)) // نزولی — جدیدترین اول
  if (!Number.isFinite(keep) || keep < 0) return []
  return valid.slice(Math.max(keep, 0))
}

/** گوارش مسیر برای رشتهٔ SQL — کوتیشن تکی دوبرابر می‌شود (پایان تزریق مسیر) */
export function escapeSqlPath(p: string): string {
  return `'${p.replace(/'/g, "''")}'`
}

type G = typeof globalThis & {
  __karaBackupRunning?: boolean
  __karaBackupLast?: {
    ok: boolean
    file?: string
    bytes?: number
    ms: number
    at: string
    error?: string
  }
  __karaBackupFailures?: number
  __karaBackupLastFailureAt?: string | null
}

function g(): G {
  return globalThis as G
}

/** مسیر واقعی فایل دیتابیسِ متصل — از PRAGMA database_list (نه حدس از env) */
export async function resolveMainDbFile(): Promise<string | null> {
  const rows = await db.$queryRawUnsafe<Array<{ name?: string; file?: string }>>('PRAGMA database_list')
  const main = rows.find((r) => r.name === 'main' && r.file && r.file.length > 0)
  return main?.file ?? null
}

/** پوشهٔ پشتیبان‌ها — هم‌ریزِ فایل دیتابیس (در standalone هم درست می‌ماند) */
export function backupDirOf(mainDbFile: string): string {
  return path.join(path.dirname(mainDbFile), 'backups')
}

/** فهرست پشتیبان‌های موجود — جدیدترین اول؛ شکست سیسئم بی‌صدا → [] */
export function listBackups(dir?: string): Array<{ name: string; bytes: number; mtime: string }> {
  try {
    const target = dir ?? ''
    const entries = readdirSync(target)
    const out: Array<{ name: string; bytes: number; mtime: string }> = []
    for (const name of entries) {
      if (!isValidBackupFile(name)) continue
      try {
        const st = statSync(path.join(target, name))
        out.push({ name, bytes: st.size, mtime: st.mtime.toISOString() })
      } catch {
        /* فایل بین readdir و stat حذف شده — نادیده */
      }
    }
    out.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0))
    return out
  } catch {
    return []
  }
}

/**
 * اعتبارسنجی ساختاری فایل پشتیبان — با ATTACH روی همان اتصال زنده،
 * PRAGMA quick_check فایل پشتیبان اجرا می‌شود؛ پاس «ok» یعنی پشتیبان
 * یک دیتابیس سالم و کامل است (پایانِ «فایل کپی‌شده = پشتیبان»).
 */
export async function verifyBackupFile(mainDbFile: string, backupFile: string): Promise<{ ok: boolean; check: string }> {
  const alias = 'kara_bk_verify'
  await db.$queryRawUnsafe(`ATTACH DATABASE ${escapeSqlPath(backupFile)} AS ${alias}`)
  try {
    const rows = await db.$queryRawUnsafe<Array<{ 'quick_check(kara_bk_verify)': string }>>(
      `PRAGMA ${alias}.quick_check`,
    )
    const first = rows[0] ?? ({} as Record<string, string>)
    const value = (first as Record<string, string>)['quick_check(kara_bk_verify)'] ?? (Object.values(first)[0] as string | undefined) ?? ''
    return { ok: value === 'ok', check: value || '(empty)' }
  } finally {
    try {
      await db.$queryRawUnsafe(`DETACH DATABASE ${alias}`)
    } catch {
      /* detach شکست‌خورده در مسیر خطا — اتصال بسته می‌شود و alias آزاد می‌شود */
    }
  }
}

export type HotBackupResult =
  | { ok: true; file: string; bytes: number; ms: number; pruned: string[]; check: 'ok' }
  | { ok: false; error: string; ms: number; pruned: [] }

/**
 * پشتیبان‌گیری گرم — کل زنجیره در یک فراخوانی:
 *  ۱) گارد هم‌زمانی (دومین فراخوانی موازی بلافاصله شکست می‌گیرد)
 *  ۲) wal_checkpoint(TRUNCATE) — فشرده‌سازی WAL پیش از خواندن صفحات
 *  ۳) VACUUM INTO — snapshot سازگار و فشرده در فایل پشتیبان (بدون توقف سرویس)
 *  ۴) quick_check روی خروجی — پشتیبانِ بی‌اعتبار حذف نمی‌شود بلکه «شکست» ثبت می‌شود
 *  ۵) گردش نگهداشت — فقط فایل‌های معتبرِ محصول؛ جدیدترین‌ها می‌مانند
 *  ۶) ممیزی زنجیره‌دار — عملیات عملیاتی پشتیبان در AuditLog ثبت می‌شود
 */
export async function runHotBackup(opts?: { actorId?: string | null; retention?: number }): Promise<HotBackupResult> {
  const gThis = g()
  const t0 = Date.now()
  if (gThis.__karaBackupRunning) {
    return { ok: false, error: 'پشتیبان‌گیری دیگری در جریان است', ms: Date.now() - t0, pruned: [] }
  }
  gThis.__karaBackupRunning = true
  try {
    const mainDbFile = await resolveMainDbFile()
    if (!mainDbFile) {
      recordFailure('مسیر فایل دیتابیس از PRAGMA database_list حل نشد')
      return { ok: false, error: 'مسیر فایل دیتابیس حل نشد', ms: Date.now() - t0, pruned: [] }
    }
    const dir = backupDirOf(mainDbFile)
    try {
      mkdirSync(dir, { recursive: true })
    } catch (e) {
      const msg = `ساخت پوشهٔ پشتیبان ناممکن: ${String(e)}`
      recordFailure(msg)
      return { ok: false, error: msg, ms: Date.now() - t0, pruned: [] }
    }

    // ۲) checkpoint WAL — فایل پشتیبان مستقل از WAL شکل می‌گیرد
    try {
      await db.$queryRawUnsafe('PRAGMA wal_checkpoint(TRUNCATE)')
    } catch {
      /* شکست checkpoint بحرانی نیست — VACUUM INTO خودش snapshot سازگار می‌گیرد */
    }

    // ۳) VACUUM INTO — فقط از فایل‌های معتبرِ محصول گردش می‌شود
    // فاز P5 (باگ برخورد نام): نام فایل وضوح ثانیه دارد؛ دو پشتیبان پشت‌سرهم در
    // همان ثانیه از دو فرایند مختلف (مثلاً POST ادمین و آمون خط فرمانی) نام یکسان
    // می‌گیرند و VACUUM INTO روی فایل موجود شکست می‌خورد — تا وضوح آزاد شود صبر
    // می‌کنیم (حداکثر ۵ تلاش)؛ گارد هم‌زمانی درون‌فرایندی برخورد هم‌فرایندی را از قبل می‌بندد.
    const fileName = backupFileName()
    const target = path.join(dir, fileName)
    if (target === mainDbFile) {
      recordFailure('مسیر پشتیبان با فایل زنده هم‌ارز شد — عملیات لغو شد')
      return { ok: false, error: 'مسیر پشتیبان نامعتبر', ms: Date.now() - t0, pruned: [] }
    }
    let targetResolved = target
    for (let attempt = 0; attempt < 5 && existsSync(targetResolved); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1100))
      targetResolved = path.join(dir, backupFileName())
    }
    if (existsSync(targetResolved)) {
      recordFailure('نام پشتیبان پس از ۵ تلاش همچنان برخوردی است — عملیات لغو شد')
      return { ok: false, error: 'نام پشتیبان برخوردی است', ms: Date.now() - t0, pruned: [] }
    }
    try {
      await db.$queryRawUnsafe(`VACUUM INTO ${escapeSqlPath(targetResolved)}`)
    } catch (e) {
      const msg = `VACUUM INTO شکست خورد: ${e instanceof Error ? e.message : String(e)}`
      recordFailure(msg)
      return { ok: false, error: msg, ms: Date.now() - t0, pruned: [] }
    }

    // ۴) اعتبارسنجی ساختاری خروجی
    const verify = await verifyBackupFile(mainDbFile, targetResolved)
    if (!verify.ok) {
      const msg = `پشتیبان quick_check نداد (${verify.check})`
      recordFailure(msg)
      try {
        unlinkSync(target) // پشتیبانِ خراب نگه داشته نمی‌شود
      } catch {
        /* حذف شکست‌خورده — فایل در گردش بعدی بی‌اعتبار دیده نمی‌شود چون quick_check قبلاً شکست را ثبت کرد */
      }
      return { ok: false, error: msg, ms: Date.now() - t0, pruned: [] }
    }

    let bytes = 0
    try {
      bytes = statSync(targetResolved).size
    } catch {
      bytes = 0
    }

    // ۵) گردش نگهداشت — حداقل همین پشتیبان تازه نگه داشته می‌شود
    const keep = Math.max(opts?.retention ?? BACKUP_RETENTION_DEFAULT, 1)
    const names = listBackups(dir).map((b) => b.name)
    const toDelete = selectBackupsToDelete(names, keep)
    const pruned: string[] = []
    for (const name of toDelete) {
      try {
        unlinkSync(path.join(dir, name))
        pruned.push(name)
      } catch {
        /* فایل قفل‌شده در ویندوز/دیسک — در گردش بعدی دوباره تلاش می‌شود */
      }
    }

    const ms = Date.now() - t0
    const newBaseName = targetResolved.includes('/') ? targetResolved.slice(targetResolved.lastIndexOf('/') + 1) : targetResolved
    gThis.__karaBackupLast = { ok: true, file: targetResolved, bytes, ms, at: new Date().toISOString() }
    void logAudit({
      actorId: opts?.actorId ?? null,
      action: 'BACKUP_CREATE',
      entity: 'database',
      entityId: newBaseName,
      after: { file: newBaseName, bytes, ms, pruned: pruned.length },
    }).catch(() => {
      /* شکست ممیزی هرگز پشتیبان سالم را شکست نمی‌شمارد — auditHealthSnapshot شکست را می‌شمارد */
    })
    return { ok: true, file: targetResolved, bytes, ms, pruned, check: 'ok' }
  } finally {
    gThis.__karaBackupRunning = false
  }
}

function recordFailure(error: string): void {
  const gThis = g()
  gThis.__karaBackupLast = { ok: false, error, ms: 0, at: new Date().toISOString() }
  gThis.__karaBackupFailures = (gThis.__karaBackupFailures ?? 0) + 1
  gThis.__karaBackupLastFailureAt = new Date().toISOString()
}

/** بستهٔ سلامت پشتیبان‌گیری برای /api/health — پایانِ شکست بی‌صدای پشتیبان شبانه */
export function backupHealthSnapshot(): {
  failures: number
  lastFailureAt: string | null
  last: G['__karaBackupLast']
} {
  const gThis = g()
  return {
    failures: gThis.__karaBackupFailures ?? 0,
    lastFailureAt: gThis.__karaBackupLastFailureAt ?? null,
    last: gThis.__karaBackupLast,
  }
}

// فاز P5 — اسکوپ ماژولی: قرارداد مشترک ماژول‌های اسکلت
export {}
