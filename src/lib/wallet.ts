import type { Prisma } from '@prisma/client'
import { ApiError } from './api'

type Tx = Prisma.TransactionClient

// کیف پول با دفترچه دوطرفه (دلتا ۲.۱-۶)
// در SQLite نوشتن‌ها سریال هستند؛ در PostgreSQL نسخه عملیاتی از
// SELECT ... FOR UPDATE روی ردیف Wallet برای قفل ردیفی استفاده می‌شود.

export async function ensureWallet(tx: Tx, orgId: string) {
  return tx.wallet.upsert({ where: { orgId }, update: {}, create: { orgId, balance: BigInt(0) } })
}

export async function creditWallet(tx: Tx, orgId: string, txnId: string, amount: number, sourceAccount: string) {
  const amountBig = BigInt(Math.round(amount))
  if (amountBig <= BigInt(0)) throw new ApiError('مبلغ نامعتبر است', 400)
  await tx.wallet.update({ where: { orgId }, data: { balance: { increment: amountBig } } })
  await tx.ledgerEntry.createMany({
    data: [
      // ورود پول به کیف پول سازمان → بدهکار حساب کیف پول
      { txnId, accountCode: `wallet:${orgId}`, orgId, debit: amountBig, credit: BigInt(0) },
      // خروج پول از حساب منبع (درگاه/بانک) → بستانکار
      { txnId, accountCode: sourceAccount, orgId: null, debit: BigInt(0), credit: amountBig },
    ],
  })
}

export async function debitWallet(tx: Tx, orgId: string, txnId: string, amount: number, destinationAccount: string) {
  const amountBig = BigInt(Math.round(amount))
  if (amountBig <= BigInt(0)) throw new ApiError('مبلغ نامعتبر است', 400)
  const wallet = await tx.wallet.findUnique({ where: { orgId } })
  if (!wallet) throw new ApiError('کیف پول یافت نشد', 500)
  if (wallet.balance < amountBig) {
    throw new ApiError('موجودی کیف پول کافی نیست', 402, 'WALLET_INSUFFICIENT')
  }
  await tx.wallet.update({ where: { orgId }, data: { balance: { decrement: amountBig } } })
  await tx.ledgerEntry.createMany({
    data: [
      // خروج پول از کیف پول → بستانکار حساب کیف پول
      { txnId, accountCode: `wallet:${orgId}`, orgId, debit: BigInt(0), credit: amountBig },
      // ورود پول به حساب مقصد (درآمد اشتراک) → بدهکار
      { txnId, accountCode: destinationAccount, orgId: null, debit: amountBig, credit: BigInt(0) },
    ],
  })
}

// ثبت پرداخت مشتری به فاکتور — خارج از کیف پول سازمان، با ثبت دفترچه
export async function ledgerCustomerPayment(tx: Tx, orgId: string, txnId: string, amount: number) {
  const amountBig = BigInt(Math.round(amount))
  await tx.ledgerEntry.createMany({
    data: [
      { txnId, accountCode: `cash:${orgId}`, orgId, debit: amountBig, credit: BigInt(0) },
      { txnId, accountCode: `revenue:${orgId}`, orgId, debit: BigInt(0), credit: amountBig },
    ],
  })
}
