/*
  فاز P5 (نسخهٔ ۴۹.۰) — ضرب توکن واقعی برای تست بار روی بیلد عملیاتی
  روی بیلد production، OTP آزمایشی نداریم (دروازهٔ استقرار آن را می‌شکند) —
  پس این اسکریپت کاربران آزمایشی را مستقیم در DB می‌سازد و نشست واقعی با
  createSession (همان مسیر محصولی) و همان AUTH_SECRET ضرب می‌کند؛ توکن‌ها را
  در stdout چاپ نمی‌کند — در فایلی که مسیرش از آرگومان می‌آید می‌نویسد
  (پایان افشای توکن در لاگ).

  اجرا: bun scripts/mint-load-users.ts <تعداد> <مسیر فایل خروجی>
*/
import { writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { db } from '../src/lib/db'
import { createSession } from '../src/lib/auth'

async function main(): Promise<void> {
  const n = Number(process.argv[2] ?? '8')
  const outPath = process.argv[3]
  if (!Number.isFinite(n) || n < 1 || n > 64 || !outPath) {
    console.error('کاربرد: bun scripts/mint-load-users.ts <تعداد ۱..۶۴> <مسیر فایل خروجی>')
    process.exit(2)
  }
  const tokens: string[] = []
  for (let i = 0; i < n; i++) {
    const phone = '0914' + String(Date.now() % 100000000).padStart(8, '0') + String(i)
    const user = await db.user.create({
      data: {
        phone,
        systemRole: 'NONE',
        status: 'ACTIVE',
      },
    })
    const { access } = await createSession(user.id, 'kara-loadtest-mint')
    tokens.push(access)
  }
  writeFileSync(outPath, tokens.join(','), { mode: 0o600 })
  console.log(`${n} توکن در ${outPath} ضرب شد`)
  await db.$disconnect()
}

main().catch((e) => {
  console.error('خطا:', e)
  process.exit(1)
})

// فاز P5 — اسکوپ ماژولی: قرارداد مشترک اسکریپت‌های آزمون
export {}
