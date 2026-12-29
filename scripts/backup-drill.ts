/*
  فاز P5 (نسخهٔ ۴۹.۰) — آمون بازیابی پشتیبان (Backup Drill)
  اصل عملیاتی: «پشتیبان آزمون‌نشده، پشتیبان نیست» — این اسکریپت زنجیرهٔ کامل
  پشتیبان‌گیری → اعتبارسنجی → بازیابی ساختاری را با کد واقعی محصول اجرا می‌کند:

   ۱) پشتیبان گرم با موتور محصول (runHotBackup — checkpoint + VACUUM INTO + گردش)
   ۲) اعتبارسنجی موتور محصول (verifyBackupFile — ATTACH + quick_check)
   ۳) اعتبارسنجی مستقل با اتصال کاملاً جدید روی فایل پشتیبان:
      - PRAGMA quick_check روی فایل بازشده
      - موجود بودن جداول اصلی و شمارش ردیف‌ها
      - مقایسهٔ تک‌جهتهٔ صندوق: شمارش پشتیبان ≤ شمارش زنده (رشد یک‌سویه)
   ۴) گزارش فارسی + کد خروج (شکست = خروج غیرصفر — مناسب cron و مانیتور)

  اجرا: bun scripts/backup-drill.ts
  پیش‌نیاز: DATABASE_URL روی همان دیتابیس محیط هدف (سرور لازم نیست).
*/
import { PrismaClient } from '@prisma/client'
import { runHotBackup, verifyBackupFile, listBackups, resolveMainDbFile, backupDirOf, BACKUP_RETENTION_DEFAULT } from '../src/lib/dbbackup'
import { db } from '../src/lib/db'

let pass = 0
let fail = 0
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    pass++
    console.log(`  ✓ ${name}`)
  } else {
    fail++
    console.log(`  ✗ ${name} ${detail}`)
  }
}

// جداول کلیدی مالی/عملیاتی — حضور و شمارش‌پذیری هرکدام آزمون می‌شود
const KEY_TABLES = ['Organization', 'User', 'Invoice', 'Customer', 'CatalogItem', 'AuditLog', 'Session', 'Wallet', 'Txn'] as const

async function main(): Promise<void> {
  console.log('── آمون بازیابی پشتیبان کارا (فاز P5) ──')

  const mainDbFile = await resolveMainDbFile()
  check('مسیر فایل دیتابیس زنده حل شد', typeof mainDbFile === 'string' && (mainDbFile?.length ?? 0) > 0, String(mainDbFile))
  if (!mainDbFile) process.exit(1)

  console.log('── ۱) پشتیبان گرم با موتور محصول ──')
  const before = listBackups(backupDirOf(mainDbFile)).length
  const res = await runHotBackup()
  check('پشتیبان‌گیری گرم موفق', res.ok === true, res.ok ? '' : res.error)
  if (!res.ok) process.exit(1)
  check(`زمان پشتیبان‌گیری منطقی (${res.ms}ms < ۱۵s)`, res.ms < 15_000, String(res.ms))
  check('فایل پشتیبان غیرتهی', res.bytes > 0, `${res.bytes} bytes`)
  // باگ شکنندگی آزمون (کشف در اجرای درون smoke): در لبهٔ سقف گردش نگهداشت،
  // ایجاد پشتیبان تازه + حذف کهنه‌ترین یعنی شمارش ثابت می‌ماند — محصول درست رفتار
  // می‌کرد و ادعای «شمارش +۱» نادرست بود. واریانت‌های درست: حضور فایل تازه در
  // فهرست گردش‌یافته + رعایت سقف نگهداشت.
  const after = listBackups(backupDirOf(mainDbFile))
  const newBase = res.file.includes('/') ? res.file.slice(res.file.lastIndexOf('/') + 1) : res.file
  check('فایل تازه در فهرست گردش‌یافته حضور دارد', after.some((b) => b.name === newBase), `new=${newBase} list=${after.map((b) => b.name).join(',')}`)
  check(`سقف گردش نگهداشت رعایت شد (${after.length} ≤ ${BACKUP_RETENTION_DEFAULT}؛ قبل ${before})`, after.length <= BACKUP_RETENTION_DEFAULT && after.length >= 1)

  console.log('── ۲) اعتبارسنجی موتور محصول ──')
  const verify = await verifyBackupFile(mainDbFile, res.file)
  check('quick_check موتور محصول: ok', verify.ok, verify.check)

  console.log('── ۳) بازیابی مستقل با اتصال کاملاً جدید ──')
  const url = `file:${res.file}?connection_limit=1&pool_timeout=30`
  const bk = new PrismaClient({ datasources: { db: { url } } })
  try {
    const qc = await bk.$queryRawUnsafe<Array<{ 'quick_check(main)': string } | Record<string, string>>>('PRAGMA quick_check')
    const qcVal = String(Object.values(qc[0] ?? {})[0] ?? '')
    check('quick_check اتصال مستقل: ok', qcVal === 'ok', qcVal)

    // جداول اصلی باید در پشتیبان موجود و شمارش‌پذیر باشند — جدول غایب یعنی پشتیبان ناقص
    const bkCounts: Record<string, number> = {}
    let tablesOk = true
    for (const table of KEY_TABLES) {
      try {
        const rows = await bk.$queryRawUnsafe<Array<{ c: bigint }>>(`SELECT COUNT(*) as c FROM "${table}"`)
        bkCounts[table] = Number(rows[0]?.c ?? -1)
      } catch (e) {
        tablesOk = false
        console.log(`    · جدول ${table} در پشتیبان خوانده نشد: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`)
        bkCounts[table] = -1
      }
    }
    check(`همهٔ ${KEY_TABLES.length} جدول کلیدی در پشتیبان موجودند`, tablesOk)
    check('پشتیبان حاوی سازمان است (بازیابی معنادار)', (bkCounts['Organization'] ?? -1) >= 1, `count=${bkCounts['Organization']}`)
    check('پشتیبان حاوی کاربر است', (bkCounts['User'] ?? -1) >= 1, `count=${bkCounts['User']}`)

    console.log('── ۴) مقایسهٔ تک‌جهتهٔ شمارش‌ها (پشتیبان ≤ زنده) ──')
    let monotonic = true
    const details: string[] = []
    for (const table of KEY_TABLES) {
      if (bkCounts[table] < 0) {
        monotonic = false
        continue
      }
      const liveRows = await db.$queryRawUnsafe<Array<{ c: bigint }>>(`SELECT COUNT(*) as c FROM "${table}"`)
      const live = Number(liveRows[0]?.c ?? -1)
      const ok = bkCounts[table] <= live
      if (!ok) monotonic = false
      details.push(`${table}: bk=${bkCounts[table]}/live=${live}${ok ? '' : ' ✗'}`)
    }
    check('شمارش همهٔ جداول در پشتیبان ≤ زنده (رشد یک‌سویه)', monotonic, details.join(' · '))
    console.log('    ' + details.join(' · '))
  } finally {
    await bk.$disconnect().catch(() => {})
  }

  console.log('')
  console.log(`نتیجهٔ آمون: ${pass} پاس، ${fail} شکست — پشتیبان سالم در ${res.file}`)
  if (fail > 0) process.exit(1)
}

main()
  .catch((e) => {
    console.error('خطای آمون:', e)
    process.exit(1)
  })
  .finally(() => {
    void db.$disconnect().catch(() => {})
  })

// فاز P5 — اسکوپ ماژولی: قرارداد مشترک اسکریپت‌های آزمون
export {}
