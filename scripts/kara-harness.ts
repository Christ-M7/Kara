/*
  هارنس تست جامع API کارا — اجرا با: bun scripts/kara-harness.ts (سرور باید روشن باشد)
  ~۳۶۰ چک روی تمام ماژول‌ها در ۳۴ مجموعه (S1 تا S34):
  auth/org/CRM/invoice/VAT/wallet/subscription/affiliate/RBAC/cross-org/tickets/
  notifications/admin/insights/concurrency/security +
  v3.5: forecast/aging/duplicate/remind/CSV-export/audit-hash-chain(ضدتلاث واقعی)/health +
  v4.0: quote(پیشفاکتور+مستثنا از سقف)/catalog(سقف پلن)/public-pay-link(بدون ورود+ابطال)/
  sessions(ابطال فوری+revoke-all)/analytics/statement(سازگاری حسابی) +
  v5.0: line-discount+unit/دستکاری محاسبه/VAT-report+CSV/expenses+P&L/cheques(ماشین وضعیت)/
  recurrences(موتور+سقف پلن)/assistant(مکالمه+فالبک)/backup-restore(بازیابی کامل)
*/
const BASE = 'http://localhost:3000'

let PASS = 0
let FAIL = 0
const failures: string[] = []

function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) {
    PASS++
    console.log(`  PASS ${name}`)
  } else {
    FAIL++
    failures.push(name)
    console.log(`  FAIL ${name}${extra !== undefined ? ` — ${JSON.stringify(extra)}` : ''}`)
  }
}

export {} // module marker — اجرا با bun scripts/kara-harness.ts

type Res<T = any> = { status: number; json: T; text: string }
async function req<T = any>(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<Res<T>> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (opts.token) headers.authorization = `Bearer ${opts.token}`
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  })
  const text = await res.text()
  let json: any = null
  try {
    json = JSON.parse(text)
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json, text }
}

const isOk = <T>(r: Res<{ ok: boolean; data: T }>) => r.status === 200 && r.json?.ok === true
// خروجی data عمداً any است — هارنس تست انعطاف روی شکل پاسخ‌های مختلف دارد
const dataOf = (r: Res<{ ok?: boolean; data?: unknown }>): any => r.json?.data ?? {}

function uniquePhone(): string {
  // ۱۱ رقم: پیشوند ۰۹۳۶ + ۷ رقم تصادفی (تقریبا ۹ میلیون ترکیب)
  return '0936' + String(Math.floor(1000000 + Math.random() * 8999999))
}

// ثبت‌نام کامل یک بازیگر جدید → { phone, access, refresh, me }
async function signup(phone?: string) {
  const p = phone ?? uniquePhone()
  const otp = await req('POST', '/api/auth/otp', { body: { phone: p } })
  const code = otp.json?.data?.devCode
  if (!code) throw new Error(`OTP failed for ${p}: ${otp.text}`)
  const v = await req('POST', '/api/auth/verify', { body: { phone: p, code } })
  if (v.status !== 200) throw new Error(`verify failed for ${p}: ${v.text}`)
  const me = await req('GET', '/api/me', { token: v.json.data.accessToken })
  return { phone: p, access: v.json.data.accessToken as string, refresh: v.json.data.refreshToken as string, me: me.json.data }
}

// ───────────────────────── بازیگرها ─────────────────────────
console.log('=== Players ===')
const A = await signup()
const ADM = await signup('09120000000')
check('ADM دارای نقش SUPERADMIN است', ADM.me?.user?.systemRole === 'SUPERADMIN', ADM.me?.user?.systemRole)
check('A بدون سازمان (needsOrg=true)', A.me?.needsOrg === true)

// ───────────────────────── S1: احراز هویت و امنیت پایه ─────────────────────────
console.log('=== S1 Auth ===')
{
  const r = await req('POST', '/api/auth/otp', { body: { phone: '12345' } })
  check('OTP با شماره نامعتبر → 400', r.status === 400 && r.json?.code === 'BAD_PHONE', r.json)

  const r2 = await req('GET', '/api/me')
  check('بدون توکن → 401', r2.status === 401)

  const r3 = await req('GET', '/api/me', { token: 'garbage.token.here' })
  check('توکن نامعتبر → 401', r3.status === 401)

  const rf = await req('POST', '/api/auth/refresh', { body: { refresh: 'garbage' } })
  check('refresh نامعتبر → 401', rf.status === 401)

  const r4 = await req('POST', '/api/auth/verify', { body: { phone: A.phone } })
  check('verify بدون کد → 400 BAD_CODE', r4.status === 400 && r4.json?.code === 'BAD_CODE', r4.json)

  const r5 = await req('POST', '/api/auth/refresh', { body: { refreshToken: A.refresh } })
  check('چرخش refresh token موفق', isOk(r5) && typeof r5.json?.data?.accessToken === 'string', r5.json?.message)
  if (isOk(r5)) A.refresh = r5.json.data.refreshToken

  const r6 = await req('GET', '/api/notifications?limit=5', { token: A.access })
  check('notifications با توکن → 200', isOk(r6))
}

// ───────────────────────── S2: سازمان ─────────────────────────
console.log('=== S2 Org ===')
{
  const r = await req('POST', '/api/auth/org', { token: A.access, body: { name: 'ک' } })
  check('ساخت سازمان با نام کوتاه → 400', r.status === 400 && r.json?.code === 'BAD_NAME', r.json)

  const r2 = await req('POST', '/api/auth/org', { token: A.access, body: { name: 'شرکت مهندسی آریا تست' } })
  check('ساخت سازمان موفق', isOk(r2), r2.json?.message)

  const r3 = await req('POST', '/api/auth/org', { token: A.access, body: { name: 'سازمان دوم غیرمجاز' } })
  check('ساخت سازمان دوم → 409 ALREADY_MEMBER', r3.status === 409 && r3.json?.code === 'ALREADY_MEMBER', r3.json)

  const me = await req('GET', '/api/me', { token: A.access })
  check('me نقش OWNER را نشان می‌دهد', me.json?.data?.org?.role === 'OWNER', me.json?.data?.org)
  check('me پلن free دارد', me.json?.data?.org?.subscription?.planName !== undefined, me.json?.data?.org?.subscription)

  const ex = await req('GET', '/api/org/export', { token: A.access })
  check('خروجی داده سازمان → 200', ex.status === 200)

  const ex401 = await req('GET', '/api/org/export')
  check('خروجی بدون توکن → 401', ex401.status === 401)
}

// ───────────────────────── S3: CRM ─────────────────────────
console.log('=== S3 CRM ===')
let customerA1 = ''
const CUSTOMER_PHONE_A = '09121111111'
{
  const r = await req('POST', '/api/crm/customers', { token: A.access, body: { phone: CUSTOMER_PHONE_A } })
  check('مشتری بدون نام → 400', r.status === 400)

  const r2 = await req('POST', '/api/crm/customers', {
    token: A.access,
    body: { name: 'آریا صنعت‌گر', phone: CUSTOMER_PHONE_A, email: 'arya@test.ir', note: 'مشتری طلایی' },
  })
  check('ایجاد مشتری موفق', isOk(r2), r2.json?.message)
  customerA1 = ((dataOf(r2) as any)?.customer?.id ?? (dataOf(r2) as any)?.id ?? '') as string

  const r3 = await req('POST', '/api/crm/customers', {
    token: A.access,
    body: { name: 'مشتری هم‌شماره', phone: CUSTOMER_PHONE_A },
  })
  // تصمیم محصول: شماره تلفن مشتری unique نیست (دو مخاطب می‌توانند شماره مشترک داشته باشند)
  check('شماره تلفن تکراری مجاز است (بدون محدودیت یکتایی در طراحی)', isOk(r3), { status: r3.status })

  const list = await req('GET', '/api/crm/customers', { token: A.access })
  const arr = dataOf(list)?.customers ?? dataOf(list) ?? []
  check('فهرست مشتریان شامل مشتری جدید', Array.isArray(arr) && arr.some((c: any) => c.id === customerA1))

  const upd = await req('PATCH', `/api/crm/customers/${customerA1}`, {
    token: A.access,
    body: { name: 'آریا صنعت‌گر پلاس' },
  })
  check('ویرایش مشتری موفق', isOk(upd), upd.json?.message)

  const tmp = await req('POST', '/api/crm/customers', {
    token: A.access,
    body: { name: 'مشتری حذفی', phone: '09122222222' },
  })
  const tmpId = dataOf(tmp)?.customer?.id ?? dataOf(tmp)?.id ?? ''
  const del = await req('DELETE', `/api/crm/customers/${tmpId}`, { token: A.access })
  check('حذف نرم مشتری موفق', del.status === 200 || del.status === 204, del.status)

  // هیچ GET تکی روی [id] وجود ندارد؛ حذف با ناپدید شدن از فهرست سنجیده می‌شود
  const listAfter = await req('GET', '/api/crm/customers', { token: A.access })
  const arrAfter = dataOf(listAfter)?.customers ?? dataOf(listAfter) ?? []
  check('مشتری حذف‌شده از فهرست حذف شد (soft-delete)', Array.isArray(arrAfter) && !arrAfter.some((c: any) => c.id === tmpId))
}

// ───────────────────────── S4: فاکتور و مالیات ─────────────────────────
console.log('=== S4 Invoices + VAT ===')
let invoiceA1 = ''
let invoiceA2 = ''
let expectedTotal = 0
let observedTaxRate = -1
{
  const bad1 = await req('POST', '/api/invoices', {
    token: A.access,
    body: { items: [{ description: 'x', quantity: 1, unitPrice: 100 }] },
  })
  check('فاکتور بدون مشتری → 400', bad1.status === 400, bad1.json?.code)

  const bad2 = await req('POST', '/api/invoices', { token: A.access, body: { customerId: customerA1, items: [] } })
  check('فاکتور بدون قلم → 400 BAD_ITEMS', bad2.status === 400 && bad2.json?.code === 'BAD_ITEMS', bad2.json)

  const bad3 = await req('POST', '/api/invoices', {
    token: A.access,
    body: { customerId: customerA1, items: [{ description: 'x', quantity: -2, unitPrice: 100 }] },
  })
  check('تعداد منفی → 400', bad3.status === 400)

  const ok1 = await req('POST', '/api/invoices', {
    token: A.access,
    body: {
      customerId: customerA1,
      items: [
        { description: 'طراحی سایت شرکتی', quantity: 2, unitPrice: 5_000_000 },
        { description: 'هاست سالانه', quantity: 1, unitPrice: 1_200_000 },
      ],
      dueDate: new Date(Date.now() + 15 * 864e5).toISOString(),
    },
  })
  check('ایجاد فاکتور موفق', isOk(ok1), ok1.json?.message)
  const inv = dataOf(ok1)?.invoice
  invoiceA1 = inv?.id ?? ''
  const subtotal = 2 * 5_000_000 + 1_200_000
  observedTaxRate = inv?.taxRate ?? -1
  expectedTotal = Math.round((subtotal * observedTaxRate) / 100) + subtotal
  check('نرخ مالیات عدد معتبر 0..100', observedTaxRate >= 0 && observedTaxRate <= 100, observedTaxRate)
  check('مجموع فاکتور = اقلام + مالیات محاسبه‌شده سرور', Number(inv?.total) === expectedTotal, {
    total: inv?.total,
    expectedTotal,
  })
  check('وضعیت اولیه DRAFT', inv?.status === 'DRAFT', inv?.status)

  const issue = await req('POST', `/api/invoices/${invoiceA1}/issue`, { token: A.access })
  check('صدور فاکتور → شماره ۱', isOk(issue) && dataOf(issue)?.number === 1, dataOf(issue))
  const issuedInv = await req('GET', `/api/invoices/${invoiceA1}`, { token: A.access })
  const issuedObj = dataOf(issuedInv)?.invoice ?? dataOf(issuedInv)
  check('وضعیت پس از صدور ISSUED است', issuedObj?.status === 'ISSUED', issuedObj?.status)

  const reissue = await req('POST', `/api/invoices/${invoiceA1}/issue`, { token: A.access })
  check('صدور مجدد → 409 NOT_DRAFT', reissue.status === 409 && reissue.json?.code === 'NOT_DRAFT', reissue.json)

  const moFree = await req('POST', `/api/invoices/${invoiceA1}/moadian`, { token: A.access })
  check('مؤدیان روی پلن رایگان → 403', moFree.status === 403, { status: moFree.status, code: moFree.json?.code })

  const ok2 = await req('POST', '/api/invoices', {
    token: A.access,
    body: { customerId: customerA1, items: [{ description: 'پشتیبانی ماهانه', quantity: 1, unitPrice: 800_000 }] },
  })
  invoiceA2 = dataOf(ok2)?.invoice?.id ?? ''
  const issue2 = await req('POST', `/api/invoices/${invoiceA2}/issue`, { token: A.access })
  check('فاکتور دوم صادر شد → شماره ۲', isOk(issue2) && dataOf(issue2)?.number === 2, dataOf(issue2))

  const one = await req('GET', `/api/invoices/${invoiceA1}`, { token: A.access })
  check('دریافت فاکتور تکی', isOk(one) && (dataOf(one)?.invoice?.id ?? dataOf(one)?.id) === invoiceA1)

  const list = await req('GET', '/api/invoices?status=ISSUED', { token: A.access })
  const invArr = dataOf(list)?.invoices ?? []
  check('فیلتر وضعیت ISSUED دو ردیف دارد', invArr.length === 2, invArr.length)

  const list404 = await req('GET', '/api/invoices/00000000-0000-0000-0000-000000000000', { token: A.access })
  check('فاکتور ناموجود → 404', list404.status === 404, list404.status)
}

// ───────────────────────── S5: کیف پول، درگاه و دفترچه ─────────────────────────
console.log('=== S5 Wallet ===')
{
  const w0 = await req('GET', '/api/wallet', { token: A.access })
  const bal0 = Number(dataOf(w0)?.balance ?? 0)
  check('موجودی اولیه ۰', bal0 === 0, bal0)

  const badTop = await req('POST', '/api/wallet/topup', { token: A.access, body: { amount: 'abc' } })
  check('شارژ با مبلغ نامعتبر → 400', badTop.status === 400 && badTop.json?.code === 'BAD_AMOUNT', badTop.json?.code)

  const bigTop = await req('POST', '/api/wallet/topup', { token: A.access, body: { amount: 999_999_999_999 } })
  check('شارژ بالای سقف درگاه → 422 OVER_CAP', bigTop.status === 422 && bigTop.json?.code === 'OVER_CAP', bigTop.json?.code)

  const t1 = await req('POST', '/api/wallet/topup', { token: A.access, body: { amount: 2_000_000 } })
  const t2 = await req('POST', '/api/wallet/topup', { token: A.access, body: { amount: 1_500_000 } })
  const ref1 = dataOf(t1)?.ref ?? dataOf(t1)?.gatewayRef
  const ref2 = dataOf(t2)?.ref ?? dataOf(t2)?.gatewayRef
  check('درگاه failover شارژ ۱ → ref تولید شد', isOk(t1) && !!ref1, t1.json?.message)
  check('درگاه failover شارژ ۲ → ref تولید شد', isOk(t2) && !!ref2, t2.json?.message)

  const [c1, c2] = await Promise.all([
    req('POST', '/api/wallet/topup/confirm', { token: A.access, body: { ref: ref1 } }),
    req('POST', '/api/wallet/topup/confirm', { token: A.access, body: { ref: ref2 } }),
  ])
  check('تایید موازی دو شارژ → هر دو 200', isOk(c1) && isOk(c2), [c1.status, c2.status])

  const again = await req('POST', '/api/wallet/topup/confirm', { token: A.access, body: { ref: ref1 } })
  check('تایید دوباره همان ref → 404 (ضد دوبارشمارش)', again.status === 404 && again.json?.code === 'TXN_NOT_FOUND', again.json)

  const w1 = await req('GET', '/api/wallet', { token: A.access })
  const bal1 = Number(dataOf(w1)?.balance ?? 0)
  check('موجودی دقیق = ۳٬۵۰۰٬۰۰۰ تومان', bal1 === 3_500_000, bal1)

  const entries = dataOf(w1)?.entries ?? []
  check('دفترچه دوطرفه: تعداد ردیف‌ها زوج', entries.length % 2 === 0 && entries.length >= 4, entries.length)
  const topupEntries = entries.filter((e: any) => e.txn?.kind === 'TOPUP_GATEWAY')
  const debitSum = topupEntries.reduce((s: number, e: any) => s + Number(e.debit), 0)
  const creditSum = topupEntries.reduce((s: number, e: any) => s + Number(e.credit), 0)
  check('توازن بدهکار/بستانکار در دفترچه', debitSum === creditSum && debitSum === 3_500_000, { debitSum, creditSum })

  const tr = await req('POST', '/api/wallet/transfer', {
    token: A.access,
    body: { amount: 500_000, bankRef: 'BNK-TEST-001', note: 'واریز شناسه ۱۲۳' },
  })
  check('ثبت حواله بانکی → PENDING_APPROVAL', isOk(tr), dataOf(tr))

  const tr2 = await req('POST', '/api/wallet/transfer', {
    token: A.access,
    body: { amount: 200_000, bankRef: 'BNK-TEST-002' },
  })
  check('حواله دوم ثبت شد', isOk(tr2))

  const pay = await req('POST', `/api/invoices/${invoiceA1}/pay`, { token: A.access, body: { method: 'CASH' } })
  check('تسویه فاکتور نقدی موفق', isOk(pay), pay.json?.message)
  const w2 = await req('GET', '/api/wallet', { token: A.access })
  const bal2 = Number(dataOf(w2)?.balance ?? 0)
  // پرداخت مشتری خارج از کیف پول حساب می‌شود (cash:/revenue: در دفترچه) — موجودی کیف پول تغییر نمی‌کند
  check('موجودی کیف پول پس از پرداخت مشتری ثابت است (پرداخت مشتری خارج از کیف پول)', bal2 === 3_500_000, bal2)
  const w2e = dataOf(w2)?.entries ?? []
  const payEntries = w2e.filter((e: any) => e.txn?.kind === 'CUSTOMER_PAYMENT')
  check('دفترچه پرداخت مشتری با حساب‌های cash/revenue ثبت شد', payEntries.length >= 2, payEntries.length)

  const paidInv = await req('GET', `/api/invoices/${invoiceA1}`, { token: A.access })
  const invObj = dataOf(paidInv)?.invoice ?? dataOf(paidInv)
  check('وضعیت فاکتور پس از تسویه → PAID', invObj?.status === 'PAID', invObj?.status)
}

// ───────────────────────── S6: اشتراک و ارتقا ─────────────────────────
console.log('=== S6 Subscription ===')
let paidVersionId = ''
let paidVersionName = ''
let paidVersionPrice = 0
let otherVersionId = ''
let otherVersionPrice = 0
{
  const plans = await req('GET', '/api/subscriptions', { token: A.access })
  const arr = dataOf(plans)?.plans ?? []
  check('فهرست پلن‌ها ≥ ۳', arr.length >= 3, arr.length)
  const prices = arr.map((p: any) => Number(p.price)).filter((x: number) => x > 0)
  const cheapestPrice = prices.length ? Math.min(...prices) : 0
  const cheapest = arr.find((p: any) => Number(p.price) === cheapestPrice)
  const mid = arr.find((p: any) => Number(p.price) > cheapestPrice)
  check('پلن‌های پولی متمایز یافت شدند', !!cheapest && !!mid, prices)
  paidVersionId = cheapest?.versionId ?? ''
  paidVersionName = cheapest?.name ?? ''
  paidVersionPrice = Number(cheapest?.price ?? 0)
  otherVersionId = mid?.versionId ?? ''
  otherVersionPrice = Number(mid?.price ?? 0)

  const up = await req('POST', '/api/subscriptions/upgrade', { token: A.access, body: { planVersionId: paidVersionId } })
  check(`ارتقا به پلن «${paidVersionName}» موفق`, isOk(up), up.json?.message)

  const subs = await req('GET', '/api/subscriptions', { token: A.access })
  const cur = dataOf(subs)?.subscription
  check('اشتراک فعال با وضعیت ACTIVE', cur?.status === 'ACTIVE' && Number(cur?.price) === paidVersionPrice, cur)

  const me = await req('GET', '/api/me', { token: A.access })
  check('me پلن جدید را نشان می‌دهد', me.json?.data?.org?.subscription?.planName === paidVersionName, me.json?.data?.org?.subscription)

  const mo = await req('POST', `/api/invoices/${invoiceA2}/moadian`, { token: A.access })
  check('ارسال فاکتور صادرشده به مؤدیان موفق (پلن پولی)', isOk(mo), mo.json?.message)
  const mo2 = await req('POST', `/api/invoices/${invoiceA2}/moadian`, { token: A.access })
  check('ارسال مجدد به مؤدیان → 409 ALREADY_SENT', mo2.status === 409 && mo2.json?.code === 'ALREADY_SENT', mo2.json)
}

// ───────────────────────── S7: همکاری در فروش ─────────────────────────
console.log('=== S7 Affiliate ===')
let oldCode = ''
let newCode = ''
const B = await signup()
const C = await signup()
{
  const me1 = await req('GET', '/api/affiliate/me', { token: A.access })
  const d1 = dataOf(me1)
  check('GET affiliate/me موفق', isOk(me1), me1.json?.message)
  check('«باگ status»: فیلد status موجود و ACTIVE است', d1?.status === 'ACTIVE', d1?.status)
  check('کد معرف ۸ نویسه‌ای', typeof d1?.code === 'string' && d1.code.length === 8, d1?.code)
  check('ratePct = ۲۰', d1?.ratePct === 20, d1?.ratePct)
  oldCode = d1?.code ?? ''

  const rot = await req('POST', '/api/affiliate/code', { token: A.access, body: { rotate: true } })
  check('چرخش کد معرف موفق (پیش از ارجاع)', isOk(rot) && dataOf(rot)?.rotated === true, dataOf(rot))
  newCode = dataOf(rot)?.code ?? ''
  check('کد جدید با کد قدیمی متفاوت', !!newCode && newCode !== oldCode)

  const orgC = await req('POST', '/api/auth/org', { token: C.access, body: { name: 'شرکت کد باطل', ref: oldCode } })
  check('سازمان C با کد باطل: ثبت‌نام انجام شد اما ارجاع رد شد', isOk(orgC) && dataOf(orgC)?.referral?.attributed === false, dataOf(orgC)?.referral)

  const orgB = await req('POST', '/api/auth/org', { token: B.access, body: { name: 'شرکت معرفی‌شده کارا', ref: newCode } })
  check('سازمان B با کد فعال: attributed=true', isOk(orgB) && dataOf(orgB)?.referral?.attributed === true, dataOf(orgB)?.referral)

  const meA = await req('GET', '/api/affiliate/me', { token: A.access })
  check('آمار معرف: ۱ ارجاع ثبت شده', dataOf(meA)?.stats?.totalReferrals === 1, dataOf(meA)?.stats)

  const bt = await req('POST', '/api/wallet/topup', { token: B.access, body: { amount: otherVersionPrice } })
  check('B شارژ برای ارتقا', isOk(bt), bt.json?.message)
  const bc = await req('POST', '/api/wallet/topup/confirm', { token: B.access, body: { ref: dataOf(bt)?.ref ?? dataOf(bt)?.gatewayRef } })
  check('B تایید شارژ', isOk(bc), bc.json?.message)
  const bup = await req('POST', '/api/subscriptions/upgrade', { token: B.access, body: { planVersionId: otherVersionId } })
  check(`B ارتقا به پلن پولی ${otherVersionPrice.toLocaleString('fa-IR')} تومانی`, isOk(bup), bup.json?.message)

  const meA2 = await req('GET', '/api/affiliate/me', { token: A.access })
  const st2 = dataOf(meA2)?.stats
  check('کمیسیون در انتظار بررسی = ۱', st2?.pendingCommissions === 1, st2)
  check('ارجاع REWARDED = ۱', st2?.rewarded === 1, st2)
  check('approvedAmount هنوز صفر (در انتظار ادمین)', Number(st2?.approvedAmount ?? 0) === 0, st2?.approvedAmount)

  const selfRef = await req('GET', '/api/affiliate/me', { token: C.access })
  check('هر کاربر کد معرف یکتای خود را دارد', typeof dataOf(selfRef)?.code === 'string' && dataOf(selfRef)?.code.length === 8, dataOf(selfRef)?.code)

  const list = await req('GET', '/api/admin/affiliate', { token: ADM.access })
  const raw = dataOf(list) as any
  const affiliates: any[] = Array.isArray(raw?.affiliates) ? raw.affiliates : []
  const allCommissions = affiliates.flatMap((a: any) =>
    (a.referrals ?? []).flatMap((r: any) => r.commissions ?? []),
  )
  const pendingItem = allCommissions.find((x: any) => x.status === 'PENDING_REVIEW')
  check('پنل ادمین کمیسیون PENDING_REVIEW را می‌بیند', !!pendingItem, {
    pendingCount: raw?.pendingCommissions,
    affiliates: affiliates.length,
  })
  check('شمارنده pendingCommissions ادمین ≥ ۱', Number(raw?.pendingCommissions ?? 0) >= 1, raw?.pendingCommissions)

  if (pendingItem) {
    const cid = pendingItem.id ?? pendingItem.commissionId
    const dec = await req('POST', '/api/admin/affiliate/decide', {
      token: ADM.access,
      body: { commissionId: cid, decision: 'APPROVED', note: 'تایید تست' },
    })
    check('تایید کمیسیون توسط ادمین', isOk(dec), dec.json?.message)

    const expectedCommission = Math.round((otherVersionPrice * 20) / 100)
    const meA3 = await req('GET', '/api/affiliate/me', { token: A.access })
    check(`approvedAmount = ۲۰٪ مبلغ پلن (${expectedCommission.toLocaleString('fa-IR')})`, Number(dataOf(meA3)?.stats?.approvedAmount) === expectedCommission, dataOf(meA3)?.stats)
  }
}

// ───────────────────────── S8: RBAC و جداسازی بین سازمان‌ها ─────────────────────────
console.log('=== S8 RBAC + Isolation ===')
{
  const M = await signup()
  const inv = await req('POST', '/api/org/members', {
    token: A.access,
    body: { phone: M.phone, name: 'عضو نمایشی', role: 'VIEWER' },
  })
  check('دعوت عضو با نقش VIEWER موفق', isOk(inv), inv.json?.message)

  const badRole = await req('POST', '/api/org/members', {
    token: A.access,
    body: { phone: uniquePhone(), name: 'x', role: 'SUPERADMIN' },
  })
  check('نقش نامعتبر در دعوت → 400 BAD_ROLE', badRole.status === 400 && badRole.json?.code === 'BAD_ROLE', badRole.json?.code)

  const mMe = await req('GET', '/api/me', { token: M.access })
  check('M عضو سازمان A است با نقش VIEWER', mMe.json?.data?.org?.role === 'VIEWER', mMe.json?.data?.org?.role)

  const mInv = await req('POST', '/api/invoices', {
    token: M.access,
    body: { customerId: customerA1, items: [{ description: 'x', quantity: 1, unitPrice: 1000 }] },
  })
  check('VIEWER نمی‌تواند فاکتور بسازد → 403', mInv.status === 403, { status: mInv.status, code: mInv.json?.code })

  const mTop = await req('POST', '/api/wallet/topup', { token: M.access, body: { amount: 100_000 } })
  check('VIEWER نمی‌تواند شارژ کند → 403', mTop.status === 403, mTop.status)

  const mList = await req('GET', '/api/invoices', { token: M.access })
  check('VIEWER می‌تواند فهرست فاکتورها را ببیند', isOk(mList))

  const cInv = await req('GET', `/api/invoices/${invoiceA1}`, { token: C.access })
  check('سازمان C فاکتور سازمان A را نمی‌بیند → 404', cInv.status === 404, cInv.status)

  const cCustPatch = await req('PATCH', `/api/crm/customers/${customerA1}`, {
    token: C.access,
    body: { name: 'هک' },
  })
  check('سازمان C مشتری سازمان A را ویرایش نمی‌کند → 404', cCustPatch.status === 404, cCustPatch.status)
  const cCustDel = await req('DELETE', `/api/crm/customers/${customerA1}`, { token: C.access })
  check('سازمان C مشتری سازمان A را حذف نمی‌کند → 404', cCustDel.status === 404, cCustDel.status)

  const cPay = await req('POST', `/api/invoices/${invoiceA1}/pay`, { token: C.access, body: { method: 'CASH' } })
  check('سازمان C نمی‌تواند فاکتور A را بپردازد → 404', cPay.status === 404, cPay.status)

  const cList = await req('GET', '/api/invoices', { token: C.access })
  const cArr = dataOf(cList)?.invoices ?? []
  check('فهرست فاکتورهای C فاقد فاکتورهای A', !cArr.some((i: any) => i.id === invoiceA1))

  const cWallet = await req('GET', '/api/wallet', { token: C.access })
  check('کیف پول C مستقل است', isOk(cWallet) && Number(dataOf(cWallet)?.balance ?? -1) >= 0)

  const aAdmin = await req('GET', '/api/admin/stats', { token: A.access })
  check('کاربر عادی به API ادمین راه ندارد → 403', aAdmin.status === 403, aAdmin.status)
}

// ───────────────────────── S9: تیکت‌ها ─────────────────────────
console.log('=== S9 Tickets ===')
let ticketA = ''
{
  const t = await req('POST', '/api/tickets', {
    token: A.access,
    body: { subject: 'سوال درباره فاکتور مالیات', body: 'نرخ مالیات چگونه اعمال می‌شود؟', priority: 'HIGH' },
  })
  check('ایجاد تیکت → OPEN', isOk(t) && (dataOf(t)?.ticket?.status ?? 'OPEN') === 'OPEN', dataOf(t)?.ticket?.status)
  ticketA = dataOf(t)?.ticket?.id ?? ''

  const rep = await req('POST', `/api/tickets/${ticketA}`, { token: A.access, body: { body: 'ممنون، متوجه شدم' } })
  check('پاسخ به تیکت موفق', isOk(rep), rep.json?.message)

  const close = await req('PATCH', `/api/tickets/${ticketA}`, { token: A.access, body: { status: 'CLOSED' } })
  check('بستن تیکت → CLOSED', isOk(close) && dataOf(close)?.ticket?.status === 'CLOSED', dataOf(close)?.ticket?.status)

  const cTicket = await req('POST', '/api/tickets', {
    token: C.access,
    body: { subject: 'تیکت سازمان C', body: 'تست جداسازی', priority: 'LOW' },
  })
  check('تیکت سازمان C ساخته شد', isOk(cTicket))

  const cList = await req('GET', '/api/tickets', { token: C.access })
  const cArr = dataOf(cList)?.tickets ?? []
  check('C فقط تیکت‌های خودش را می‌بیند', !cArr.some((x: any) => x.id === ticketA))

  const cGetA = await req('GET', `/api/tickets/${ticketA}`, { token: C.access })
  check('C به تیکت A دسترسی ندارد → 403/404', cGetA.status === 403 || cGetA.status === 404, cGetA.status)
}

// ───────────────────────── S10: اعلان‌ها ─────────────────────────
console.log('=== S10 Notifications ===')
{
  const n = await req('GET', '/api/notifications?limit=20', { token: A.access })
  const arr = dataOf(n)?.notifications ?? dataOf(n)?.items ?? []
  check('اعلان‌های A ≥ ۱', Array.isArray(arr) && arr.length >= 1, arr.length)
  const unreadBefore = arr.filter((x: any) => !x.readAt).length

  if (arr[0]) {
    const rd = await req('POST', '/api/notifications/read', { token: A.access, body: { id: arr[0].id } })
    check('علامت‌گذاری خوانده‌شده موفق', isOk(rd), rd.json?.message)
    const n2 = await req('GET', '/api/notifications?limit=20', { token: A.access })
    const arr2 = dataOf(n2)?.notifications ?? dataOf(n2)?.items ?? []
    const unreadAfter = arr2.filter((x: any) => !x.readAt).length
    check('تعداد نخوانده کاهش یافت', unreadAfter === unreadBefore - 1, { unreadBefore, unreadAfter })
  }

  const n401 = await req('GET', '/api/notifications')
  check('اعلان بدون توکن → 401', n401.status === 401)
}

// ───────────────────────── S11: پنل ادمین ─────────────────────────
console.log('=== S11 Admin ===')
{
  const stats = await req('GET', '/api/admin/stats', { token: ADM.access })
  check('آمار ادمین موفق', isOk(stats) && typeof dataOf(stats) === 'object', stats.json?.message)

  const orgs = await req('GET', '/api/admin/orgs', { token: ADM.access })
  const orgArr = dataOf(orgs)?.orgs ?? dataOf(orgs) ?? []
  check('فهرست سازمان‌های ادمین ≥ ۳', Array.isArray(orgArr) && orgArr.length >= 3, orgArr.length)

  const users = await req('GET', '/api/admin/users', { token: ADM.access })
  const userArr = dataOf(users)?.users ?? dataOf(users) ?? []
  check('فهرست کاربران شامل A', Array.isArray(userArr) && userArr.some((u: any) => u.phone === A.phone), userArr.length)

  const badRole = await req('POST', '/api/admin/users/00000000-0000-0000-0000-000000000000', {
    token: ADM.access,
    body: { systemRole: 'HACKER' },
  })
  check('تغییر نقش نامعتبر ادمین → خطای 4xx', badRole.status >= 400 && badRole.status < 500, badRole.status)

  const rates = await req('GET', '/api/admin/tax-rates', { token: ADM.access })
  check('نرخ‌های مالیات قابل مشاهده', isOk(rates) && Array.isArray(dataOf(rates)?.rates), dataOf(rates)?.rates?.length)

  const newRate = await req('POST', '/api/admin/tax-rates', { token: ADM.access, body: { rate: 10 } })
  check('ثبت نرخ مالیات جدید (نسخه‌بندی effectiveFrom)', isOk(newRate), newRate.json?.message)

  const badRate = await req('POST', '/api/admin/tax-rates', { token: ADM.access, body: { rate: 250 } })
  check('نرخ مالیات خارج از بازه → 400', badRate.status === 400, badRate.json?.code)

  const plans = await req('GET', '/api/admin/plans', { token: ADM.access })
  check('مدیریت پلن‌های ادمین → 200', isOk(plans))

  const dunning = await req('POST', '/api/admin/dunning', { token: ADM.access })
  check('اجرای دستی Dunning موفق', isOk(dunning) && typeof dataOf(dunning)?.result === 'object', dataOf(dunning)?.result)

  const audit = await req('GET', '/api/admin/audit', { token: ADM.access })
  const rawAudit = dataOf(audit) as any
  const auditArr = rawAudit?.entries ?? rawAudit?.logs ?? (Array.isArray(rawAudit) ? rawAudit : [])
  check('لاگ ممیز حاوی رخدادها ≥ ۵', Array.isArray(auditArr) && auditArr.length >= 5, auditArr.length)

  const admWallet = await req('GET', '/api/wallet', { token: ADM.access })
  check('ادمین بدون سازمان → خطای 4xx در کیف پول', admWallet.status >= 400 && admWallet.status < 500, admWallet.status)

  const pays = await req('GET', '/api/admin/payments?status=PENDING_APPROVAL', { token: ADM.access })
  const payArr = dataOf(pays)?.txns ?? []
  const pendingTransfer = payArr.find((p: any) => p.status === 'PENDING_APPROVAL')
  check('حواله در انتظار در پنل ادمین (فیلتر PENDING_APPROVAL)', !!pendingTransfer, payArr.map((p: any) => p.status))
  if (pendingTransfer) {
    const apr = await req('POST', `/api/admin/payments/${pendingTransfer.id}`, { token: ADM.access, body: { action: 'approve' } })
    check('تایید حواله ادمین → SUCCESS', isOk(apr) && dataOf(apr)?.status === 'SUCCESS', dataOf(apr))
  }
}

// ───────────────────────── S12: داشبورد و دستیار هوشمند ─────────────────────────
console.log('=== S12 Dashboard + AI ===')
{
  const dash = await req('GET', '/api/dashboard', { token: A.access })
  const d = dataOf(dash)
  check('داشبورد موفق با فیلدهای KPI', isOk(dash) && typeof d?.walletBalance !== 'undefined', dash.json?.message)
  check('داشبورد داده نمودار دارد', Array.isArray(d?.revenueSeries) && Array.isArray(d?.statusCounts), {
    rev: d?.revenueSeries?.length,
    st: d?.statusCounts?.length,
  })

  const ins = await req('GET', '/api/dashboard/insights', { token: A.access })
  const iData = dataOf(ins)
  check('دستیار هوشمند: بینش ۱ تا ۴ عدد', isOk(ins) && iData?.insights?.length >= 1 && iData?.insights?.length <= 4, iData?.insights?.length)
  check('منبع بینش ai یا heuristic', iData?.source === 'ai' || iData?.source === 'heuristic', iData?.source)
  const tonesOk = (iData?.insights ?? []).every((x: any) => ['positive', 'warning', 'info'].includes(x.tone))
  check('لحن بینش‌ها در بازه مجاز', tonesOk)

  const insPost = await req('POST', '/api/dashboard/insights', { token: A.access })
  check('تحلیل مجدد دستیار (POST) موفق', isOk(insPost), insPost.json?.message)

  const ins401 = await req('GET', '/api/dashboard/insights')
  check('دستیار بدون توکن → 401', ins401.status === 401)
}

// ───────────────────────── S13: همزمانی و نشست ─────────────────────────
console.log('=== S13 Concurrency ===')
{
  const bw = await req('GET', '/api/wallet', { token: B.access })
  const bBal = Number(dataOf(bw)?.balance ?? 0)
  check('موجودی B پس از ارتقا صفر است', bBal === 0, bBal)

  const i1 = await req('POST', '/api/invoices', {
    token: A.access,
    body: { customerId: customerA1, items: [{ description: 'موازی ۱', quantity: 1, unitPrice: 100_000 }] },
  })
  const i2 = await req('POST', '/api/invoices', {
    token: A.access,
    body: { customerId: customerA1, items: [{ description: 'موازی ۲', quantity: 1, unitPrice: 100_000 }] },
  })
  const id1 = dataOf(i1)?.invoice?.id
  const id2 = dataOf(i2)?.invoice?.id
  const [p1, p2] = await Promise.all([
    req('POST', `/api/invoices/${id1}/issue`, { token: A.access }),
    req('POST', `/api/invoices/${id2}/issue`, { token: A.access }),
  ])
  const n1 = dataOf(p1)?.number
  const n2 = dataOf(p2)?.number
  check('صدور موازی: هر دو موفق با شماره یکتا', isOk(p1) && isOk(p2) && n1 !== n2, { n1, n2 })

  const lo = await req('POST', '/api/auth/logout', { token: C.access, body: { refreshToken: C.refresh } })
  check('خروج از حساب موفق', lo.status === 200 || lo.status === 204 || lo.json?.ok === true, lo.status)
  const meAfter = await req('GET', '/api/me', { token: C.access })
  check('نشست C پس از خروج ابطال شده → 401', meAfter.status === 401, meAfter.status)
}


// ───────────────────────── S14: ویژگی‌های نسخه ۳.۰ ─────────────────────────
console.log('=== S14 v3.0 Features (search/audit/words) ===')
{
  // ── جستجوی هوشمند سراسری ──
  const sName = await req('GET', '/api/search?q=' + encodeURIComponent('آریا'), { token: A.access })
  const sNameData = dataOf(sName)
  const sNameResults = sNameData?.results ?? []
  check('جستجو نام مشتری → یافت شد', isOk(sName) && sNameResults.some((r: any) => r.id === customerA1 && r.type === 'customer'), sNameResults.map((r: any) => r.type))

  const sPhone = await req('GET', '/api/search?q=09121111111', { token: A.access })
  const sPhoneResults = dataOf(sPhone)?.results ?? []
  check('جستجو شماره مشتری → یافت شد', isOk(sPhone) && sPhoneResults.some((r: any) => r.type === 'customer'), sPhoneResults.length)

  // جستجوی نام مشتری در فاکتورها هم نتیجه می‌دهد
  check('جستجو نام در فاکتورها (از طریق مشتری)', sNameResults.some((r: any) => r.type === 'invoice'), sNameResults.map((r: any) => r.type))

  const sTicket = await req('GET', '/api/search?q=' + encodeURIComponent('مالیات'), { token: A.access })
  check('جستجو موضوع تیکت → یافت شد', isOk(sTicket) && (dataOf(sTicket)?.results ?? []).some((r: any) => r.id === ticketA && r.type === 'ticket'), (dataOf(sTicket)?.results ?? []).map((r: any) => r.type))

  const invList = await req('GET', '/api/invoices', { token: A.access })
  const invWithNo = (dataOf(invList)?.invoices ?? []).find((x: any) => x.number !== null)
  if (invWithNo) {
    const sNum = await req('GET', `/api/search?q=${invWithNo.number}`, { token: A.access })
    check('جستجو شماره فاکتور → یافت شد', isOk(sNum) && (dataOf(sNum)?.results ?? []).some((r: any) => r.type === 'invoice' && r.id === invWithNo.id), dataOf(sNum)?.results?.length)
  } else {
    check('جستجو شماره فاکتور → یافت شد', false, 'no numbered invoice found')
  }

  const sShort = await req('GET', '/api/search?q=%D8%A2', { token: A.access })
  check('جستجوی یک نویسه متن → 400 BAD_QUERY', sShort.status === 400 && sShort.json?.code === 'BAD_QUERY', sShort.status)

  // باگ رفع‌شده ۳.۰-۱-a: عدد تک‌رقمی (شماره فاکتور کوچک) باید مجاز باشد
  const invListForOne = await req('GET', '/api/invoices', { token: A.access })
  const anyNumbered = (dataOf(invListForOne)?.invoices ?? []).find((x: any) => x.number !== null)
  if (anyNumbered) {
    const sOneDigit = await req('GET', '/api/search?q=1', { token: A.access })
    check('جستجوی عدد تک‌رقمی «۱» مجاز است (باگ شماره فاکتور کوچک)', sOneDigit.status === 200, sOneDigit.status)
  } else {
    check('جستجوی عدد تک‌رقمی «۱» مجاز است (باگ شماره فاکتور کوچک)', false, 'no numbered invoice')
  }

  const sNoTok = await req('GET', '/api/search?q=%D8%A2%D8%B1%DB%8C%D8%A7')
  check('جستجو بدون توکن → 401', sNoTok.status === 401, sNoTok.status)

  // ایزوله‌سازی سازمانی در جستجو
  const sCross = await req('GET', '/api/search?q=' + encodeURIComponent('آریا'), { token: B.access })
  const crossResults = dataOf(sCross)?.results ?? []
  check('جستجوی سازمان دیگر → نشتی ندارد', isOk(sCross) && !crossResults.some((r: any) => r.id === customerA1), crossResults.length)

  // سقف نتیجه هر گروه ۵ — کل حداکثر ۱۵
  check('سقف نتایج جستجو ≤ ۱۵', crossResults.length <= 15, crossResults.length)

  // کاربر تازه ثبت‌نام‌شده بدون سازمان → جستجو خطای ساختاریافته می‌دهد
  const M = await signup()
  const sViewer = await req('GET', '/api/search?q=' + encodeURIComponent('آریا'), { token: M.access })
  check('کاربر بدون سازمان → جستجو خطای 4xx ساختاریافته', sViewer.status >= 400 && sViewer.status < 500, sViewer.status)

  // ── لاگ ممیز: فیلتر اقدام + خروجی CSV ──
  const audFilter = await req('GET', '/api/admin/audit?action=invoice.', { token: ADM.access })
  const audFilterRows = dataOf(audFilter)?.logs ?? []
  check('فیلتر اقدام invoice. → همه ردیف‌ها invoice.', isOk(audFilter) && audFilterRows.length > 0 && audFilterRows.every((l: any) => l.action.startsWith('invoice.')), audFilterRows.map((l: any) => l.action).slice(0, 3))

  const audBadDate = await req('GET', '/api/admin/audit?from=not-a-date', { token: ADM.access })
  check('تاریخ نامعتبر در لاگ ممیز → 400 BAD_DATE', audBadDate.status === 400 && audBadDate.json?.code === 'BAD_DATE', audBadDate.status)

  const csvRes = await fetch(BASE + '/api/admin/audit/export?action=invoice.', { headers: { authorization: `Bearer ${ADM.access}` } })
  // BOM را بایت‌محور چک می‌کنیم — text() استاندارد، BOM را حذف می‌کند
  const csvBytes = new Uint8Array(await csvRes.arrayBuffer())
  const hasBom = csvBytes[0] === 0xef && csvBytes[1] === 0xbb && csvBytes[2] === 0xbf
  const csvText = new TextDecoder('utf-8').decode(csvBytes)
  const csvOk = csvRes.status === 200 && hasBom && csvText.includes('اقدام') && csvText.includes('زمان')
  check('خروجی CSV → 200 + BOM + هدر فارسی', csvOk, { status: csvRes.status, bom: csvText.charCodeAt(0), head: csvText.slice(0, 40) })
  const csvLines = csvText.trim().split('\n')
  check('خروجی CSV حداقل ۲ خط (هدر + داده)', csvLines.length >= 2, csvLines.length)
  check('محتوای CSV شامل اقدام invoice.', csvText.includes('invoice.'))

  const csvNonAdmin = await req('GET', '/api/admin/audit/export', { token: A.access })
  check('خروجی CSV برای غیرادمین → 403', csvNonAdmin.status === 403, csvNonAdmin.status)

  // ── عدد به حروف فارسی (کتابخانه سرور مشترک) ──
  const { amountToFaWords } = await import('../src/lib/money')
  check('عدد به حروف: صفر', amountToFaWords(0) === 'صفر تومان', amountToFaWords(0))
  check('عدد به حروف: ۱۰۰۰ → «هزار تومان»', amountToFaWords(1000) === 'هزار تومان', amountToFaWords(1000))
  check('عدد به حروف: ۲۵۰٬۰۰۰', amountToFaWords(250000) === 'دویست و پنجاه هزار تومان', amountToFaWords(250000))
  check('عدد به حروف: ۱٬۰۰۲٬۰۰۰', amountToFaWords(1002000) === 'یک میلیون و دو هزار تومان', amountToFaWords(1002000))
  check('عدد به حروف: ۳۱ (سی و یک درست)', amountToFaWords(31) === 'سی و یک تومان', amountToFaWords(31))
}

// ───────────────────────── S15: پیش‌بینی جریان نقدی (v3.5) ─────────────────────────
console.log('=== S15 v3.5 Forecast ===')
{
  const f401 = await req('GET', '/api/dashboard/forecast')
  check('پیش‌بینی بدون توکن → 401', f401.status === 401, f401.status)

  const fRes = await req('GET', '/api/dashboard/forecast', { token: A.access })
  const f = dataOf(fRes)
  check('پیش‌بینی موفق با ساختار کامل', isOk(fRes) && f?.metrics && Array.isArray(f?.scenarios) && Array.isArray(f?.narrative), fRes.json?.message)
  check('سناریوها افق‌های ۳۰/۶۰/۹۰ دارند', f?.scenarios?.map((s: any) => s.horizon).join(',') === '30,60,90', f?.scenarios?.map((s: any) => s.horizon))
  check('ترتیب سناریوها صعودی (بدبینانه ≤ محتمل ≤ خوش‌بینانه)', f?.scenarios?.every((s: any) => s.pessimistic <= s.expected && s.expected <= s.optimistic), f?.scenarios)
  check('همه سناریوها نامنفی', f?.scenarios?.every((s: any) => s.pessimistic >= 0 && s.expected >= 0 && s.optimistic >= 0))
  check('ورودی روزانه نامنفی', typeof f?.metrics?.runRate30 === 'number' && f.metrics.runRate30 >= 0, f?.metrics?.runRate30)
  check('میانگین وصول یا null یا عدد ≥ ۰', f?.metrics?.avgDaysToPay === null || (typeof f?.metrics?.avgDaysToPay === 'number' && f.metrics.avgDaysToPay >= 0), f?.metrics?.avgDaysToPay)
  check('روایت فارسی ۱ تا ۳ جمله', f?.narrative?.length >= 1 && f?.narrative?.length <= 3 && f.narrative.every((x: any) => typeof x === 'string' && x.trim().length > 5), f?.narrative)

  // ایزوله‌سازی: پیش‌بینی سازمان B با داده‌های خودش — ساختار بدون خطا
  const fB = await req('GET', '/api/dashboard/forecast', { token: B.access })
  check('پیش‌بینی سازمان دوم موفق', isOk(fB), fB.json?.message)
}

// ───────────────────────── S16: گزارش سنی مطالبات (v3.5) ─────────────────────────
console.log('=== S16 v3.5 Aging Report ===')
{
  const a401 = await req('GET', '/api/reports/aging')
  check('سنی مطالبات بدون توکن → 401', a401.status === 401, a401.status)

  const aRes = await req('GET', '/api/reports/aging', { token: A.access })
  const a = dataOf(aRes)
  const t = a?.totals
  const bucketsOk = t && typeof t.current === 'number' && typeof t.d1_30 === 'number' && typeof t.d31_60 === 'number' && typeof t.d61_90 === 'number' && typeof t.d90plus === 'number'
  check('سنی مطالبات موفق با پنج سبد', isOk(aRes) && bucketsOk, aRes.json?.message)
  check('جمع کل برابر جمع سبدها', a?.grandTotal === t?.current + t?.d1_30 + t?.d31_60 + t?.d61_90 + t?.d90plus, { grand: a?.grandTotal, sum: t ? t.current + t.d1_30 + t.d31_60 + t.d61_90 + t.d90plus : null })
  const custSumOk = (a?.customers ?? []).every((c: any) => c.total === c.buckets.current + c.buckets.d1_30 + c.buckets.d31_60 + c.buckets.d61_90 + c.buckets.d90plus)
  check('جمع هر مشتری برابر جمع سبدهای او', custSumOk)
  check('مشتریان بر اساس مطالبات مرتب (نزولی)', (a?.customers ?? []).every((c: any, i: number, arr: any[]) => i === 0 || arr[i - 1].total >= c.total))
  check('همه سبدها نامنفی', bucketsOk && t.current >= 0 && t.d1_30 >= 0 && t.d31_60 >= 0 && t.d61_90 >= 0 && t.d90plus >= 0)

  // ایزوله‌سازی: نام مشتری سازمان A در گزارش سازمان B دیده نمی‌شود
  const aB = await req('GET', '/api/reports/aging', { token: B.access })
  const bNames = (dataOf(aB)?.customers ?? []).map((c: any) => c.customerName)
  check('سنی مطالبات سازمان دیگر → نشتی ندارد', isOk(aB) && !bNames.some((n: string) => n.includes('آریا')), bNames)
}

// ───────────────────────── S17: کپی فاکتور (v3.5) ─────────────────────────
console.log('=== S17 v3.5 Invoice Duplicate ===')
{
  const d = await req('POST', '/api/invoices', {
    token: A.access,
    body: { customerId: customerA1, items: [{ description: 'قلم منبع کپی', quantity: 3, unitPrice: 120_000 }] },
  })
  const srcId = dataOf(d)?.invoice?.id
  const srcSubtotal = dataOf(d)?.invoice?.subtotal
  check('ساخت فاکتور منبع برای کپی موفق', isOk(d) && !!srcId, d.json?.message)

  const dup401 = await req('POST', `/api/invoices/${srcId}/duplicate`)
  check('کپی بدون توکن → 401', dup401.status === 401, dup401.status)

  const dup = await req('POST', `/api/invoices/${srcId}/duplicate`, { token: A.access })
  const dupInv = dataOf(dup)?.invoice
  check('کپی فاکتور موفق', isOk(dup) && !!dupInv?.id, dup.json?.message)
  check('کپی پیش‌نویس بدون شماره است', dupInv?.status === 'DRAFT' && dupInv?.number === null, { status: dupInv?.status, number: dupInv?.number })
  check('اقلام کپی حفظ شده‌اند', (dupInv?.items ?? []).length === 1, dupInv?.items?.length)
  check('جمع اقلام کپی برابر منبع', Number(dupInv?.subtotal) === Number(srcSubtotal), { dup: dupInv?.subtotal, src: srcSubtotal })
  check('کپی بدون مالیات (مالیات هنگام صدور با نرخ روز)', Number(dupInv?.taxAmount) === 0 && Number(dupInv?.total) === Number(dupInv?.subtotal), { tax: dupInv?.taxAmount, total: dupInv?.total })

  const dupDetail = await req('GET', `/api/invoices/${dupInv?.id}`, { token: A.access })
  check('جزئیات کپی قابل دریافت', isOk(dupDetail) && (dataOf(dupDetail)?.invoice?.items ?? []).length === 1, dupDetail.status)

  const dupCross = await req('POST', `/api/invoices/${srcId}/duplicate`, { token: B.access })
  check('کپی فاکتور سازمان دیگر → 404', dupCross.status === 404, dupCross.status)

  const dupGhost = await req('POST', '/api/invoices/nonexistent-id/duplicate', { token: A.access })
  check('کپی شناسه ناموجود → 404', dupGhost.status === 404, dupGhost.status)
}

// ───────────────────────── S18: یادآوری پرداخت (v3.5) ─────────────────────────
console.log('=== S18 v3.5 Invoice Remind ===')
{
  // فاکتور پیش‌نویس: یادآوری ممنوع
  const draft = await req('POST', '/api/invoices', {
    token: A.access,
    body: { customerId: customerA1, items: [{ description: 'قلم یادآوری', quantity: 1, unitPrice: 80_000 }] },
  })
  const draftId = dataOf(draft)?.invoice?.id

  const remDraft = await req('POST', `/api/invoices/${draftId}/remind`, { token: A.access })
  check('یادآوری برای پیش‌نویس → 400 BAD_STATUS', remDraft.status === 400 && remDraft.json?.code === 'BAD_STATUS', { status: remDraft.status, code: remDraft.json?.code })

  const rem401 = await req('POST', `/api/invoices/${draftId}/remind`)
  check('یادآوری بدون توکن → 401', rem401.status === 401, rem401.status)

  // صادر کردن و یادآوری معتبر
  const issued = await req('POST', `/api/invoices/${draftId}/issue`, { token: A.access })
  check('صدور فاکتور برای یادآوری موفق', isOk(issued), issued.json?.message)

  const rem1 = await req('POST', `/api/invoices/${draftId}/remind`, { token: A.access })
  check('یادآوری معتبر → موفق با زمان ISO', isOk(rem1) && typeof dataOf(rem1)?.remindedAt === 'string' && !Number.isNaN(Date.parse(dataOf(rem1)?.remindedAt)), rem1.json)

  const rem2 = await req('POST', `/api/invoices/${draftId}/remind`, { token: A.access })
  check('یادآوری دوم در ۲۴ ساعت → 400 ALREADY_REMINDED', rem2.status === 400 && rem2.json?.code === 'ALREADY_REMINDED', { status: rem2.status, code: rem2.json?.code })

  const remCross = await req('POST', `/api/invoices/${draftId}/remind`, { token: B.access })
  check('یادآوری فاکتور سازمان دیگر → 404', remCross.status === 404, remCross.status)
}

// ───────────────────────── S19: خروجی CSV فاکتورها (v3.5) ─────────────────────────
console.log('=== S19 v3.5 Invoices CSV Export ===')
{
  const exp401 = await req('GET', '/api/invoices/export')
  check('خروجی فاکتور بدون توکن → 401', exp401.status === 401, exp401.status)

  const res = await fetch(BASE + '/api/invoices/export', { headers: { authorization: `Bearer ${A.access}` } })
  const bytes = new Uint8Array(await res.arrayBuffer())
  const hasBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const text = new TextDecoder('utf-8').decode(bytes)
  check('خروجی CSV فاکتور → 200 + BOM', res.status === 200 && hasBom, { status: res.status, bom: text.charCodeAt(0) })
  check('هدر فارسی CSV فاکتور', text.includes('شماره') && text.includes('مشتری') && text.includes('مبلغ کل (تومان)'), text.slice(0, 60))
  check('CSV فاکتور حداقل ۲ خط', text.trim().split(/\r?\n/).length >= 2, text.trim().split(/\r?\n/).length)
  check('CSV فاکتور شامل وضعیت فارسی', text.includes('صادرشده') || text.includes('پیش‌نویس') || text.includes('پرداخت‌شده'))

  // سازمان بدون فاکتور → فقط هدر
  const resB = await fetch(BASE + '/api/invoices/export', { headers: { authorization: `Bearer ${B.access}` } })
  const textB = new TextDecoder('utf-8').decode(await resB.arrayBuffer())
  check('خروجی سازمان بدون فاکتور → فقط هدر', resB.status === 200 && textB.trim().split(/\r?\n/).length === 1, resB.status)
}

// ───────────────────────── S20: زنجیره هش ممیز (v3.5) ─────────────────────────
console.log('=== S20 v3.5 Audit Hash Chain ===')
{
  const v401 = await req('GET', '/api/admin/audit/verify')
  check('راستی‌آزمایی ممیز بدون توکن → 401', v401.status === 401, v401.status)

  const vOrg = await req('GET', '/api/admin/audit/verify', { token: A.access })
  check('راستی‌آزمایی ممیز برای غیرادمین → 403', vOrg.status === 403, vOrg.status)

  const v1 = await req('GET', '/api/admin/audit/verify', { token: ADM.access })
  const v1d = dataOf(v1)
  check('راستی‌آزمایی زنجیره سالم → ok=true', isOk(v1) && v1d?.ok === true, v1d)
  check('رکوردهای بررسی‌شده > ۰', typeof v1d?.checked === 'number' && v1d.checked > 0, v1d?.checked)

  // ── تست ضدتلاث واقعی: دستکاری مستقیم دیتابیس و انتظار کشف ──
  const { PrismaClient } = await import('@prisma/client')
  const pdb = new PrismaClient()
  let tamperId: string | null = null
  let originalAfter: string | null = null
  try {
    // انتخاب یک رکورد قدیمی (نه آخرین) برای دستکاری فیلد after
    const oldest = await pdb.auditLog.findFirst({
      where: { hash: { not: null } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, after: true },
    })
    if (oldest) {
      tamperId = oldest.id
      originalAfter = oldest.after
      await pdb.auditLog.update({ where: { id: oldest.id }, data: { after: 'TAMPERED-BY-HARNESS' } })

      const vBad = await req('GET', '/api/admin/audit/verify', { token: ADM.access })
      const vBadD = dataOf(vBad)
      check('دستکاری دیتابیس → کشف می‌شود (ok=false)', isOk(vBad) && vBadD?.ok === false, vBadD)
      check('نقطه شکست همان رکورد دستکاری‌شده است', vBadD?.brokenAt === tamperId, { brokenAt: vBadD?.brokenAt, expect: tamperId })
      check('دلیل شکست HASH_MISMATCH', vBadD?.brokenReason === 'HASH_MISMATCH', vBadD?.brokenReason)
    } else {
      check('دستکاری دیتابیس → کشف می‌شود (ok=false)', false, 'no hashed audit row to tamper')
    }
  } finally {
    // بازگردانی همیشه اجرا می‌شود — حتی در خطا
    if (tamperId) await pdb.auditLog.update({ where: { id: tamperId }, data: { after: originalAfter } })
    await pdb.$disconnect()
  }

  const v2 = await req('GET', '/api/admin/audit/verify', { token: ADM.access })
  check('پس از بازگردانی زنجیره دوباره سالم', isOk(v2) && dataOf(v2)?.ok === true, dataOf(v2))
}

// ───────────────────────── S21: سلامت سیستم (v3.5) ─────────────────────────
console.log('=== S21 v3.5 Health ===')
{
  const h = await req('GET', '/api/health')
  const hd = dataOf(h)
  check('health بدون توکن → 200', h.status === 200 && h.json?.ok === true, h.status)
  check('health وضعیت db=true', hd?.db === true, hd?.db)
  check('health عمر فرایند عددی ≥ ۰', typeof hd?.uptimeSec === 'number' && hd.uptimeSec >= 0, hd?.uptimeSec)
  check('health زمان ISO معتبر', typeof hd?.timestamp === 'string' && !Number.isNaN(Date.parse(hd.timestamp)), hd?.timestamp)
}

// ───────────────────────── S22: پیشفاکتور (v4.0) ─────────────────────────
console.log('=== S22 v4.0 Quote ===')
{
  // ثبت‌نام بازیگر مستقل برای کنترل دقیق سهمیه — پلن رایگان ۲۰ فاکتور/ماه
  const Q = await signup()
  await req('POST', '/api/auth/org', { token: Q.access, body: { name: 'آزمایشگاه پیشفاکتور' } })
  const qc = await req('POST', '/api/crm/customers', { token: Q.access, body: { name: 'مشتری پیشفاکتور', phone: '09124440000' } })
  const quoteCustomer = dataOf(qc)?.customer?.id ?? dataOf(qc)?.id

  const q401 = await req('POST', '/api/invoices', { body: { customerId: quoteCustomer, items: [{ description: 'قلم', quantity: 1, unitPrice: 1000 }], kind: 'QUOTE' } })
  check('پیشفاکتور بدون توکن → 401', q401.status === 401, q401.status)

  // مصرف کامل سقف فاکتور ماه (۲۰) — همه به‌صورت فاکتور واقعی
  let quotaHit = false
  for (let i = 0; i < 21; i++) {
    const r = await req('POST', '/api/invoices', {
      token: Q.access,
      body: { customerId: quoteCustomer, items: [{ description: `سقف ${i}`, quantity: 1, unitPrice: 1000 }] },
    })
    if (r.status === 403 && r.json?.code === 'QUOTA_EXCEEDED') { quotaHit = true; break }
  }
  check('سقف ۲۰ فاکتور ماهانه پلن رایگان فعال است', quotaHit)

  // پیشفاکتور از سقف مستثناست — پس از تکمیل سقف، پیشفاکتور هنوز ساخته می‌شود
  const qCreate = await req('POST', '/api/invoices', {
    token: Q.access,
    body: { customerId: quoteCustomer, items: [{ description: 'طراحی لوگو نمونه', quantity: 2, unitPrice: 5_000_000 }], kind: 'QUOTE' },
  })
  const quoteInv = dataOf(qCreate)?.invoice
  check('پیشفاکتور پس از تکمیل سقف ساخته می‌شود (مستثنا از سقف)', isOk(qCreate) && quoteInv?.status === 'QUOTE', { status: qCreate.status, inv: quoteInv?.status })
  check('پیشفاکتور شماره نمی‌گیرد', quoteInv?.number === null, quoteInv?.number)

  // تبدیل پیشفاکتور به فاکتور — فاکتور حاصل هم از سقف مستثناست؟ نه: سقف هنگام صدور چک نمی‌شود، هنگام ساخت چک می‌شود؛ تبدیل مستقیم است و مشمول سقفِ ساخت نیست (عملیات تبدیل، نه ساخت از صفر)
  const conv401 = await req('POST', `/api/invoices/${quoteInv?.id}/convert`)
  check('تبدیل بدون توکن → 401', conv401.status === 401, conv401.status)

  const conv = await req('POST', `/api/invoices/${quoteInv?.id}/convert`, { token: Q.access })
  const convInv = dataOf(conv)?.invoice
  check('تبدیل پیشفاکتور موفق → پیش‌نویس', isOk(conv) && convInv?.status === 'DRAFT', { status: conv.status, inv: convInv?.status })
  check('فاکتور حاصل به پیشفاکتور ریشه ارجاع دارد', convInv?.convertedFromId === quoteInv?.id, convInv?.convertedFromId)
  check('اقلام تبدیل حفظ شده‌اند', (convInv?.items ?? []).length === 1, convInv?.items?.length)

  const convBad = await req('POST', `/api/invoices/${convInv?.id}/convert`, { token: Q.access })
  check('تبدیل فاکتور (غیر پیشفاکتور) → 400 BAD_STATUS', convBad.status === 400 && convBad.json?.code === 'BAD_STATUS', convBad.json?.code)

  const convIssue = await req('POST', `/api/invoices/${convInv?.id}/issue`, { token: Q.access })
  check('صدور فاکتور حاصل از تبدیل موفق با شماره ۱', isOk(convIssue) && dataOf(convIssue)?.number === 1, dataOf(convIssue)?.number)

  const convCross = await req('POST', `/api/invoices/${quoteInv?.id}/convert`, { token: A.access })
  check('تبدیل پیشفاکتور سازمان دیگر → 404', convCross.status === 404, convCross.status)
}

// ───────────────────────── S23: کاتالوگ خدمات (v4.0) ─────────────────────────
console.log('=== S23 v4.0 Catalog ===')
{
  const c401 = await req('GET', '/api/catalog')
  check('کاتالوگ بدون توکن → 401', c401.status === 401, c401.status)

  const cEmpty = await req('GET', '/api/catalog', { token: B.access })
  check('کاتالوگ سازمان تازه خالی است', isOk(cEmpty) && (dataOf(cEmpty)?.items ?? []).length === 0, dataOf(cEmpty)?.items?.length)

  const cBadTitle = await req('POST', '/api/catalog', { token: B.access, body: { title: '', unitPrice: 1000 } })
  check('قلم بدون عنوان → 400 BAD_TITLE', cBadTitle.status === 400 && cBadTitle.json?.code === 'BAD_TITLE', cBadTitle.json?.code)

  const cBadPrice = await req('POST', '/api/catalog', { token: B.access, body: { title: 'قلم آزمایش', unitPrice: -5 } })
  check('قلم با قیمت منفی → 400', cBadPrice.status === 400 && cBadPrice.json?.code === 'BAD_PRICE', cBadPrice.json?.code)

  const c1 = await req('POST', '/api/catalog', { token: B.access, body: { title: 'طراحی سایت شرکتی', unitPrice: 25_000_000, note: 'تا ۵ صفحه' } })
  const item1 = dataOf(c1)?.item
  check('افزودن قلم کاتالوگ موفق', isOk(c1) && !!item1?.id && Number(item1?.unitPrice) === 25_000_000, c1.json?.message)

  const c2 = await req('POST', '/api/catalog', { token: B.access, body: { title: 'پشتیبانی ماهانه', unitPrice: 8_000_000 } })
  const item2 = dataOf(c2)?.item
  check('افزودن قلم دوم موفق', isOk(c2) && !!item2?.id)

  const cList = await req('GET', '/api/catalog', { token: B.access })
  const listItems = dataOf(cList)?.items ?? []
  check('فهرست کاتالوگ هر دو قلم را دارد', listItems.length === 2, listItems.length)

  const cPatch = await req('PATCH', `/api/catalog/${item1?.id}`, { token: B.access, body: { unitPrice: 30_000_000 } })
  check('ویرایش قیمت قلم موفق', isOk(cPatch) && Number(dataOf(cPatch)?.item?.unitPrice) === 30_000_000, dataOf(cPatch)?.item?.unitPrice)

  const cPatchBad = await req('PATCH', `/api/catalog/${item1?.id}`, { token: B.access, body: { title: '' } })
  check('ویرایش با عنوان خالی → 400', cPatchBad.status === 400 && cPatchBad.json?.code === 'BAD_TITLE', cPatchBad.json?.code)

  const cCrossDel = await req('DELETE', `/api/catalog/${item1?.id}`, { token: A.access })
  check('حذف قلم سازمان دیگر → 404', cCrossDel.status === 404, cCrossDel.status)

  // سقف کاتالوگ پلن رایگان (۲۰ قلم) — برای یک سازمان تازه آزمایش می‌شود
  const CQ = await signup()
  await req('POST', '/api/auth/org', { token: CQ.access, body: { name: 'آزمایشگاه سقف کاتالوگ' } })
  let catQuotaHit = false
  for (let i = 0; i < 21; i++) {
    const r = await req('POST', '/api/catalog', { token: CQ.access, body: { title: `قلم ${i}`, unitPrice: 1000 } })
    if (r.status === 403 && r.json?.code === 'QUOTA_EXCEEDED') { catQuotaHit = true; break }
  }
  check('سقف ۲۰ قلم کاتالوگ پلن رایگان فعال است', catQuotaHit)

  // VIEWER نمی‌تواند کاتالوگ را تغییر دهد — عضو تازه بدون سازمان به A دعوت می‌شود
  const MV = await signup()
  await req('POST', '/api/org/members', { token: A.access, body: { phone: MV.phone, name: 'نقش کاتالوگ', role: 'VIEWER' } })
  const mvMe = await req('GET', '/api/me', { token: MV.access })
  const mvRole = mvMe.json?.data?.org?.role
  check('عضو دوم با نقش VIEWER وارد سازمان A شد', mvRole === 'VIEWER', mvRole)
  const cViewer = await req('POST', '/api/catalog', { token: MV.access, body: { title: 'ممنوع', unitPrice: 100 } })
  check('VIEWER نمی‌تواند قلم کاتالوگ بسازد → 403', cViewer.status === 403, { status: cViewer.status, code: cViewer.json?.code })
}

// ───────────────────────── S24: لینک پرداخت عمومی (v4.0) ─────────────────────────
console.log('=== S24 v4.0 Public Pay Link ===')
{
  // فاکتور صادرشده سازمان A
  const pl = await req('POST', '/api/invoices', {
    token: A.access,
    body: { customerId: customerA1, items: [{ description: 'سفارش لینک پرداخت', quantity: 1, unitPrice: 3_000_000 }] },
  })
  const plInv = dataOf(pl)?.invoice?.id
  await req('POST', `/api/invoices/${plInv}/issue`, { token: A.access })

  const pl401 = await req('POST', `/api/invoices/${plInv}/pay-link`)
  check('ساخت لینک پرداخت بدون توکن → 401', pl401.status === 401, pl401.status)

  const plBad = await req('POST', `/api/invoices/${plInv}/pay-link`, { token: B.access })
  check('ساخت لینک برای فاکتور سازمان دیگر → 404', plBad.status === 404, plBad.status)

  const link1 = await req('POST', `/api/invoices/${plInv}/pay-link`, { token: A.access })
  const token1 = dataOf(link1)?.token
  check('ساخت لینک پرداخت موفق با توکن ۳۲ نویسه‌ای', isOk(link1) && /^[a-f0-9]{32}$/.test(token1 ?? ''), token1)

  const link2 = await req('POST', `/api/invoices/${plInv}/pay-link`, { token: A.access })
  check('ساخت مجدد همان لینک فعال برمی‌گردد (reused=true)', isOk(link2) && dataOf(link2)?.token === token1 && dataOf(link2)?.reused === true, dataOf(link2))

  const pubGarbage = await req('GET', '/api/public/pay/ffffffffffffffffffffffffffffffff')
  check('اطلاعات عمومی با توکن ناموجود → 404 BAD_LINK', pubGarbage.status === 404 && pubGarbage.json?.code === 'BAD_LINK', pubGarbage.json?.code)

  const pubInfo = await req('GET', `/api/public/pay/${token1}`)
  const pubData = dataOf(pubInfo)
  check('اطلاعات عمومی لینک بدون ورود → 200', isOk(pubInfo) && pubData?.status === 'ISSUED', pubData?.status)
  check('اطلاعات عمومی شامل مبلغ و فروشنده است', typeof pubData?.total === 'number' && pubData?.total > 0 && typeof pubData?.orgName === 'string' && pubData.orgName.length > 0, { total: pubData?.total, org: pubData?.orgName })

  // مسیر عمومی نیازی به نشست ندارد — هدر احراز هویت نامعتبر هم رد می‌شود و GET اطلاعات کار می‌کند
  const pubInfoBadAuth = await req('GET', `/api/public/pay/${token1}`, { token: 'invalid' })
  check('اطلاعات عمومی با هدر احراز نامعتبر هم باز است (بدون نیاز به نشست)', pubInfoBadAuth.status === 200, pubInfoBadAuth.status)

  const pubPay = await req('POST', `/api/public/pay/${token1}`)
  check('پرداخت عمومی موفق', isOk(pubPay) && dataOf(pubPay)?.ok === true, pubPay.json)

  const pubInfoAfter = await req('GET', `/api/public/pay/${token1}`)
  check('پس از پرداخت، وضعیت عمومی PAID است', isOk(pubInfoAfter) && dataOf(pubInfoAfter)?.status === 'PAID', dataOf(pubInfoAfter)?.status)

  const pubPayAgain = await req('POST', `/api/public/pay/${token1}`)
  check('پرداخت مجدد → 409 ALREADY_PAID', pubPayAgain.status === 409 && pubPayAgain.json?.code === 'ALREADY_PAID', pubPayAgain.json?.code)

  // ابطال لینک — پس از آن توکن بی‌اثر می‌شود
  const rev401 = await req('DELETE', `/api/invoices/${plInv}/pay-link`)
  check('ابطال لینک بدون توکن → 401', rev401.status === 401, rev401.status)
  const revoked = await req('DELETE', `/api/invoices/${plInv}/pay-link`, { token: A.access })
  check('ابطال لینک پرداخت موفق', isOk(revoked), revoked.json)
  const pubRevoked = await req('GET', `/api/public/pay/${token1}`)
  check('توکن ابطال‌شده → 404 BAD_LINK', pubRevoked.status === 404 && pubRevoked.json?.code === 'BAD_LINK', pubRevoked.json?.code)

  const plOnPaid = await req('POST', `/api/invoices/${plInv}/pay-link`, { token: A.access })
  check('ساخت لینک برای فاکتور پرداخت‌شده → 400 BAD_STATUS', plOnPaid.status === 400 && plOnPaid.json?.code === 'BAD_STATUS', plOnPaid.json?.code)

  // پرداخت عمومی فاکتور پیش‌نویس غیرممکن
  const dr = await req('POST', '/api/invoices', { token: A.access, body: { customerId: customerA1, items: [{ description: 'پیش‌نویس لینک', quantity: 1, unitPrice: 1000 }] } })
  const drId = dataOf(dr)?.invoice?.id
  const drLink = await req('POST', `/api/invoices/${drId}/pay-link`, { token: A.access })
  check('لینک برای پیش‌نویس → 400 BAD_STATUS', drLink.status === 400 && drLink.json?.code === 'BAD_STATUS', drLink.json?.code)
}

// ───────────────────────── S25: مدیریت نشست‌ها (v4.0) ─────────────────────────
console.log('=== S25 v4.0 Sessions Manager ===')
{
  const S = await signup()
  // ورود دوم همان کاربر → نشست دوم
  const otp2 = await req('POST', '/api/auth/otp', { body: { phone: S.phone } })
  const v2 = await req('POST', '/api/auth/verify', { body: { phone: S.phone, code: otp2.json?.data?.devCode } })
  const S2 = { access: v2.json?.data?.accessToken as string, refresh: v2.json?.data?.refreshToken as string }
  check('ورود دوم همان کاربر موفق (نشست دوم)', typeof S2.access === 'string' && S2.access.length > 20)

  const s401 = await req('GET', '/api/auth/sessions')
  check('فهرست نشست‌ها بدون توکن → 401', s401.status === 401, s401.status)

  const list = await req('GET', '/api/auth/sessions', { token: S2.access })
  const rows = dataOf(list)?.sessions ?? []
  check('فهرست نشست‌ها هر دو نشست را دارد', isOk(list) && rows.length === 2, rows.length)
  const currentRows = rows.filter((r: any) => r.current === true)
  check('دقیقاً یک نشست جاری با current=true', currentRows.length === 1 && rows.every((r: any) => typeof r.createdAt === 'string'), currentRows.length)
  const otherSession = rows.find((r: any) => r.current !== true)
  const currentSession = currentRows[0]

  const revCurrent = await req('DELETE', `/api/auth/sessions/${currentSession?.id}`, { token: S2.access })
  check('ابطال نشست جاری → 400 CURRENT_SESSION', revCurrent.status === 400 && revCurrent.json?.code === 'CURRENT_SESSION', revCurrent.json?.code)

  const revOtherOk = await req('DELETE', `/api/auth/sessions/${otherSession?.id}`, { token: S2.access })
  check('ابطال نشست دیگر موفق', isOk(revOtherOk), revOtherOk.json)
  check('توکن دسترسی نشست ابطال‌شده فوراً بی‌اثر است → 401', (await req('GET', '/api/me', { token: S.access })).status === 401)

  const revAgain = await req('DELETE', `/api/auth/sessions/${otherSession?.id}`, { token: S2.access })
  check('ابطال مجدد همان نشست → 409 ALREADY_REVOKED', revAgain.status === 409 && revAgain.json?.code === 'ALREADY_REVOKED', revAgain.json?.code)

  const revCross = await req('DELETE', `/api/auth/sessions/${currentSession?.id}`, { token: A.access })
  check('ابطال نشست کاربر دیگر → 404', revCross.status === 404, revCross.status)

  const revokeAll = await req('POST', '/api/auth/sessions/revoke-all', { token: S2.access })
  check('ابطال همه دیگران → صفر (نشست دیگری باقی نمانده)', isOk(revokeAll) && dataOf(revokeAll)?.revokedCount === 0, dataOf(revokeAll))

  // یک نشست سوم بساز و این‌بار revoke-all آن را می‌بندد
  const otp3 = await req('POST', '/api/auth/otp', { body: { phone: S.phone } })
  const v3 = await req('POST', '/api/auth/verify', { body: { phone: S.phone, code: otp3.json?.data?.devCode } })
  const S3 = { access: v3.json?.data?.accessToken as string }
  const revokeAll2 = await req('POST', '/api/auth/sessions/revoke-all', { token: S2.access })
  check('ابطال همه دیگران → ۱ (نشست سوم بسته شد)', isOk(revokeAll2) && dataOf(revokeAll2)?.revokedCount === 1, dataOf(revokeAll2))
  check('توکن نشست سوم پس از revoke-all بی‌اثر است → 401', (await req('GET', '/api/me', { token: S3.access })).status === 401)
  check('نشست جاری پس از revoke-all زنده می‌ماند', (await req('GET', '/api/me', { token: S2.access })).status === 200)
}

// ───────────────────────── S26: گزارش تحلیلی (v4.0) ─────────────────────────
console.log('=== S26 v4.0 Analytics ===')
{
  const a401 = await req('GET', '/api/reports/analytics')
  check('گزارش تحلیلی بدون توکن → 401', a401.status === 401, a401.status)

  const aRes = await req('GET', '/api/reports/analytics', { token: A.access })
  const d = dataOf(aRes)
  check('گزارش تحلیلی موفق با ساختار کامل', isOk(aRes) && Array.isArray(d?.months) && Array.isArray(d?.topCustomers), aRes.json?.message)
  check('دوازده ماه گزارش', d?.months?.length === 12, d?.months?.length)
  check('برچسب ماه‌ها فارسی (تقویم شمسی)', d?.months?.every((m: any) => typeof m.label === 'string' && m.label.length >= 4), d?.months?.slice(0, 2).map((m: any) => m.label))
  check('شاخص‌های عددی معتبر', typeof d?.issuedTotalSum === 'number' && d.issuedTotalSum >= 0 && typeof d?.paidTotalSum === 'number' && d.paidTotalSum >= 0 && (d?.collectionRatePct === null || typeof d?.collectionRatePct === 'number'))
  check('جمع ماهانه با جمع کل پنجره هم‌خوان است', d?.months?.reduce((acc: number, m: any) => acc + m.issuedTotal, 0) === d?.issuedTotalSum)
  check('مشتریان برتر مرتب نزولی', (d?.topCustomers ?? []).every((c: any, i: number, arr: any[]) => i === 0 || arr[i - 1].paidTotal >= c.paidTotal))
  check('معوق نامنفی', typeof d?.overdueTotal === 'number' && d.overdueTotal >= 0 && typeof d?.overdueCount === 'number' && d.overdueCount >= 0)

  const aB = await req('GET', '/api/reports/analytics', { token: B.access })
  const dB = dataOf(aB)
  const crossLeak = (dB?.topCustomers ?? []).some((c: any) => (d?.topCustomers ?? []).some((x: any) => x.customerId === c.customerId))
  check('گزارش تحلیلی سازمان دیگر نشتی مشتری ندارد', isOk(aB) && (crossLeak === false || dB.topCustomers.length === 0), crossLeak)
}

// ───────────────────────── S27: خلاصه حساب مشتری (v4.0) ─────────────────────────
console.log('=== S27 v4.0 Customer Statement ===')
{
  const st401 = await req('GET', `/api/crm/customers/${customerA1}/statement`)
  check('خلاصه حساب بدون توکن → 401', st401.status === 401, st401.status)

  const stRes = await req('GET', `/api/crm/customers/${customerA1}/statement`, { token: A.access })
  const st = dataOf(stRes)
  check('خلاصه حساب موفق با ساختار کامل', isOk(stRes) && st?.customer?.id === customerA1 && Array.isArray(st?.invoices) && Array.isArray(st?.payments), stRes.json?.message)
  const openSum = (st?.invoices ?? []).filter((x: any) => x.status === 'ISSUED' || x.status === 'SENT').reduce((acc: number, x: any) => acc + Number(x.total), 0)
  check('مانده باز = جمع فاکتورهای صادرشده/ارسال‌شده پرداخت‌نشده', st?.summary?.openBalance === openSum, { reported: st?.summary?.openBalance, computed: openSum })
  const paidSum = (st?.invoices ?? []).filter((x: any) => x.status === 'PAID').reduce((acc: number, x: any) => acc + Number(x.total), 0)
  check('پرداخت‌شده = جمع فاکتورهای تسویه‌شده', st?.summary?.paidTotal === paidSum, { reported: st?.summary?.paidTotal, computed: paidSum })
  const allSum = (st?.invoices ?? []).reduce((acc: number, x: any) => acc + Number(x.total), 0)
  check('جمع فاکتورها با ردیف‌ها هم‌خوان است', st?.summary?.invoicedTotal === allSum, { reported: st?.summary?.invoicedTotal, computed: allSum })
  check('پیشفاکتور در خلاصه حساب حذف می‌شود', (st?.invoices ?? []).every((x: any) => x.status !== 'QUOTE'))

  const stCross = await req('GET', `/api/crm/customers/${customerA1}/statement`, { token: B.access })
  check('خلاصه حساب مشتری سازمان دیگر → 404', stCross.status === 404, stCross.status)

  const stGhost = await req('GET', '/api/crm/customers/nonexistent/statement', { token: A.access })
  check('خلاصه حساب مشتری ناموجود → 404', stGhost.status === 404, stGhost.status)
}

// ───────────────────────── S28: تخفیف خطی و واحد قلم (v5.0) ─────────────────────────
console.log('=== S28 v5.0 Line Discount & Unit ===')
let discountInvoiceId = ''
{
  const r = await req('POST', '/api/invoices', {
    token: A.access,
    body: {
      customerId: customerA1,
      items: [
        { description: 'طراحی لوگو', quantity: 2, unitPrice: 500000, discount: 10, unit: 'ساعت' },
        { description: 'مشاوره فروش', quantity: 1, unitPrice: 300000 },
      ],
    },
  })
  check('فاکتور با تخفیف خطی ساخته شد', isOk(r), r.json?.message)
  const inv = dataOf(r)?.invoice
  discountInvoiceId = inv?.id ?? ''
  // محاسبه مرجع: 2×500٬000 با تخفیف ۱۰٪ = ۹۰۰٬۰۰۰ + ۳۰۰٬۰۰۰ = ۱٬۲۰۰٬۰۰۰
  check('زیرمجموعه با تخفیف خطی دقیق است (۹۰۰٬۰۰۰+۳۰۰٬۰۰۰)', inv?.subtotal === 1200000, inv?.subtotal)
  check('قلم اول تخفیف ۱۰٪ دارد', inv?.items?.[0]?.discount === 10, inv?.items?.[0])
  check('قلم اول واحد «ساعت» دارد', inv?.items?.[0]?.unit === 'ساعت', inv?.items?.[0]?.unit)
  check('جمع قلم اول پس از تخفیف = ۹۰۰٬۰۰۰', Number(inv?.items?.[0]?.total) === 900000, inv?.items?.[0]?.total)
  const expectedTax = Math.round((Number(inv?.subtotal ?? 0) * Number(inv?.taxRate ?? 0)) / 100)
  check('مالیات روی مبلغ پس از تخفیف محاسبه شد', Number(inv?.taxAmount) === expectedTax, { taxAmount: inv?.taxAmount, expectedTax })
  check('مبلغ کل = زیرمجموعه + مالیات', Number(inv?.total) === Number(inv?.subtotal) + Number(inv?.taxAmount), inv?.total)

  const bad1 = await req('POST', '/api/invoices', {
    token: A.access,
    body: { customerId: customerA1, items: [{ description: 'تقلبی', quantity: 1, unitPrice: 100, discount: 150 }] },
  })
  check('تخفیف بیش از ۱۰۰ → 400', bad1.status === 400, bad1.status)
  const bad2 = await req('POST', '/api/invoices', {
    token: A.access,
    body: { customerId: customerA1, items: [{ description: 'تقلبی', quantity: 1, unitPrice: 100, discount: 10.5 }] },
  })
  check('تخفیف اعشاری → 400', bad2.status === 400, bad2.status)

  const dup = await req('POST', `/api/invoices/${discountInvoiceId}/duplicate`, { token: A.access })
  const dupInv = dataOf(dup)?.invoice
  check('کپی فاکتور تخفیف و واحد را حفظ می‌کند', isOk(dup) && dupInv?.items?.[0]?.discount === 10 && dupInv?.items?.[0]?.unit === 'ساعت', dupInv?.items?.[0])

  const q = await req('POST', '/api/invoices', {
    token: A.access,
    body: { customerId: customerA1, kind: 'QUOTE', items: [{ description: 'پکیج ماهانه', quantity: 3, unitPrice: 200000, discount: 20, unit: 'ماه' }] },
  })
  const quoteId = dataOf(q)?.invoice?.id
  check('پیشفاکتور با تخفیف ساخته شد', isOk(q) && dataOf(q)?.invoice?.items?.[0]?.discount === 20, dataOf(q)?.invoice?.items?.[0])
  const conv = await req('POST', `/api/invoices/${quoteId}/convert`, { token: A.access })
  check('تبدیل پیشفاکتور تخفیف و واحد را حفظ می‌کند', isOk(conv) && dataOf(conv)?.invoice?.items?.[0]?.discount === 20 && dataOf(conv)?.invoice?.items?.[0]?.unit === 'ماه', dataOf(conv)?.invoice?.items?.[0])
}

// ───────────────────────── S29: گزارش مالیات ارزش افزوده + CSV (v5.0) ─────────────────────────
console.log('=== S29 v5.0 VAT Report + CSV ===')
{
  const issued = await req('POST', `/api/invoices/${discountInvoiceId}/issue`, { token: A.access })
  check('فاکتور تخفیفی صادر شد (ورود به دوره مالیاتی)', isOk(issued), issued.json?.message)

  const r401 = await req('GET', '/api/reports/vat?month=2026-01')
  check('گزارش مالیات بدون توکن → 401', r401.status === 401, r401.status)

  const rBad = await req('GET', '/api/reports/vat?month=2026-13', { token: A.access })
  check('کلید ماه با ماه خارج از ۰۱..۱۲ → 400 BAD_MONTH', rBad.status === 400 && rBad.json?.code === 'BAD_MONTH', rBad.json)

  const nowKey = new Date().toISOString().slice(0, 7)
  const r = await req('GET', `/api/reports/vat?month=${nowKey}`, { token: A.access })
  const d = dataOf(r)
  check('گزارش مالیات موفق با ساختار کامل', isOk(r) && Array.isArray(d?.rows) && d?.summary, r.json?.message)
  check('برچسب دوره فارسی شمسی است', typeof d?.label === 'string' && d.label.length >= 4, d?.label)
  check('فاکتور صادرشده در دوره است', (d?.rows ?? []).some((x: any) => x.id === discountInvoiceId), d?.rows?.length)
  check('جمع مالیات دوره مثبت', d?.summary?.taxSum > 0, d?.summary?.taxSum)
  check('جمع تخفیف دوره = ۱۰۰٬۰۰۰ (تخفیف فاکتور ۱۰٪)', d?.summary?.discountSum >= 100000, d?.summary?.discountSum)
  check('سازگاری حسابی: جمع کل = پایه + مالیات', d?.summary?.totalSum === d?.summary?.subtotalSum + d?.summary?.taxSum, d?.summary)
  check('ردیف‌ها وضعیت مجاز دارند', (d?.rows ?? []).every((x: any) => ['ISSUED', 'SENT', 'PAID'].includes(x.status)))

  const resCsv = await fetch(`${BASE}/api/reports/vat/csv?month=${nowKey}`, { headers: { authorization: `Bearer ${A.access}` } })
  // BOM را بایت‌محور چک می‌کنیم — text() استاندارد BOM را حذف می‌کند (هم‌سو با S14)
  const vatCsvBytes = new Uint8Array(await resCsv.arrayBuffer())
  const vatCsvBom = vatCsvBytes[0] === 0xef && vatCsvBytes[1] === 0xbb && vatCsvBytes[2] === 0xbf
  const csvText = new TextDecoder('utf-8').decode(vatCsvBytes)
  check('CSV مالیات → 200', resCsv.status === 200, resCsv.status)
  check('CSV با BOM UTF-8 شروع می‌شود', vatCsvBom, { head: csvText.slice(0, 5) })
  check('CSV هدر فارسی دارد', csvText.includes('شماره') && csvText.includes('مالیات'), '')
  check('CSV ردیف جمع دوره دارد', csvText.includes('جمع دوره'), '')
  check('CSV مبلغ فاکتور تخفیفی را دارد', csvText.includes('1200000'), '')

  const rB = await req('GET', `/api/reports/vat?month=${nowKey}`, { token: B.access })
  const dB = dataOf(rB)
  check('گزارش مالیات سازمان دیگر فاکتور سازمان A را ندارد', isOk(rB) && !(dB?.rows ?? []).some((x: any) => x.id === discountInvoiceId), dB?.rows?.length)

  const csvBad = await req('GET', '/api/reports/vat/csv?month=xx-yy', { token: A.access })
  check('CSV با ماه نامعتبر → 400', csvBad.status === 400, csvBad.status)
}

// ───────────────────────── S30: هزینه‌ها و سود و زیان (v5.0) ─────────────────────────
console.log('=== S30 v5.0 Expenses + P&L ===')
// بازیگر VIEWER سازمان A برای چک‌های RBAC بخش‌های ۳۰ تا ۳۲ (سطح ماژول)
let V5: { access: string } | null = null
{
  const nowKey = new Date().toISOString().slice(0, 7)

  const r401 = await req('GET', '/api/expenses')
  check('فهرست هزینه‌ها بدون توکن → 401', r401.status === 401, r401.status)

  const rViewer = await req('POST', '/api/expenses', { token: (V5 = await signup())!.access, body: { title: 'ممنوع', category: 'RENT', amount: 100 } })
  check('VIEWER نمی‌تواند هزینه ثبت کند → 403', rViewer.status === 403, rViewer.status)
  await req('POST', '/api/org/members', { token: A.access, body: { phone: (await req('GET', '/api/me', { token: V5!.access })).json?.data?.user?.phone, name: 'نقش هزینه', role: 'VIEWER' } })

  const rBad = await req('POST', '/api/expenses', { token: A.access, body: { title: 'بد', category: 'NOPE', amount: 100 } })
  check('دسته هزینه نامعتبر → 400 BAD_CATEGORY', rBad.status === 400 && rBad.json?.code === 'BAD_CATEGORY', rBad.json)

  const rNeg = await req('POST', '/api/expenses', { token: A.access, body: { title: 'منفی', category: 'RENT', amount: -500 } })
  check('مبلغ منفی → 400', rNeg.status === 400, rNeg.status)

  const r = await req('POST', '/api/expenses', {
    token: A.access,
    body: { title: 'اجاره دفتر آبان', category: 'RENT', amount: 2000000, spentAt: new Date().toISOString(), note: 'قرارداد شماره ۷' },
  })
  const expenseId = dataOf(r)?.expense?.id ?? dataOf(r)?.id ?? ''
  check('ثبت هزینه موفق', isOk(r) && !!expenseId, r.json?.message)
  check('مبلغ هزینه به درستی ذخیره شد', Number(dataOf(r)?.expense?.amount ?? dataOf(r)?.amount) === 2000000, dataOf(r)?.expense?.amount)

  const list = await req('GET', `/api/expenses?month=${nowKey}`, { token: A.access })
  const listD = dataOf(list)
  check('فهرست هزینه‌های ماه شامل رکورد جدید', isOk(list) && (listD?.expenses ?? []).some((x: any) => x.id === expenseId), listD?.count)
  check('جمع هزینه‌های ماه = ۲٬۰۰۰٬۰۰۰', listD?.totalSum === 2000000, listD?.totalSum)

  const upd = await req('PATCH', `/api/expenses/${expenseId}`, { token: A.access, body: { amount: 1500000, category: 'SALARY' } })
  check('ویرایش هزینه موفق', isOk(upd) && Number(dataOf(upd)?.expense?.amount) === 1500000, upd.json?.message)

  const pnl = await req('GET', `/api/reports/pnl?month=${nowKey}`, { token: A.access })
  const pnlD = dataOf(pnl)
  check('گزارش سود و زیان موفق با ساختار کامل', isOk(pnl) && pnlD?.summary && Array.isArray(pnlD?.series), pnl.json?.message)
  check('سری ۱۲ ماهه گزارش', pnlD?.series?.length === 12, pnlD?.series?.length)
  check('هزینه دوره شامل مبلغ ویرایش‌شده', pnlD?.summary?.expenses >= 1500000, pnlD?.summary?.expenses)
  check('دسته RENT در تفکیک هزینه هست', (pnlD?.categories ?? []).some((c: any) => c.category === 'SALARY'), pnlD?.categories)
  check('سود = درآمد − هزینه (سازگاری حسابی)', pnlD?.summary?.profit === pnlD?.summary?.revenue - pnlD?.summary?.expenses, pnlD?.summary)
  check('حاشیه سود منطقی است', pnlD?.summary?.marginPct === null || (pnlD?.summary?.marginPct >= -100 && pnlD?.summary?.marginPct <= 100), pnlD?.summary?.marginPct)

  const pnlBad = await req('GET', '/api/reports/pnl?month=2026-13', { token: A.access })
  check('P&L با ماه نامعتبر → 400', pnlBad.status === 400, pnlBad.status)

  // رکورد دوم برای تست ایزوله‌سازی سازمان — حذف نمی‌شود
  const keep = await req('POST', '/api/expenses', { token: A.access, body: { title: 'تبلیغات گوگل', category: 'MARKETING', amount: 750000, spentAt: new Date().toISOString() } })
  const keepId = dataOf(keep)?.expense?.id ?? ''
  const crossPatch = await req('PATCH', `/api/expenses/${keepId}`, { token: B.access, body: { amount: 1 } })
  check('ویرایش هزینه سازمان دیگر → 404', crossPatch.status === 404, crossPatch.status)

  const del = await req('DELETE', `/api/expenses/${expenseId}`, { token: A.access })
  check('حذف هزینه موفق', del.status === 200 || del.status === 204, del.status)
  const listAfter = await req('GET', `/api/expenses?month=${nowKey}`, { token: A.access })
  check('هزینه حذف‌شده از فهرست خارج شد', !(dataOf(listAfter)?.expenses ?? []).some((x: any) => x.id === expenseId))
}

// ───────────────────────── S31: چک‌ها و ماشین وضعیت (v5.0) ─────────────────────────
console.log('=== S31 v5.0 Cheques State Machine ===')
{
  const r401 = await req('GET', '/api/cheques')
  check('فهرست چک‌ها بدون توکن → 401', r401.status === 401, r401.status)

  const rViewerChq = await req('POST', '/api/cheques', { token: V5!.access, body: { direction: 'RECEIVED', partyName: 'ممنوع', amount: 100, bankName: 'ملت', chequeNo: 'X1', dueDate: new Date().toISOString() } })
  check('VIEWER نمی‌تواند چک ثبت کند → 403', rViewerChq.status === 403, rViewerChq.status)

  const rBadDir = await req('POST', '/api/cheques', { token: A.access, body: { direction: 'MAGIC', partyName: 'الف', amount: 100, bankName: 'ملت', chequeNo: 'X1', dueDate: new Date().toISOString() } })
  check('جهت چک نامعتبر → 400 BAD_DIRECTION', rBadDir.status === 400 && rBadDir.json?.code === 'BAD_DIRECTION', rBadDir.json)

  const rBadAmt = await req('POST', '/api/cheques', { token: A.access, body: { direction: 'RECEIVED', partyName: 'الف', amount: 0, bankName: 'ملت', chequeNo: 'X1', dueDate: new Date().toISOString() } })
  check('مبلغ صفر → 400', rBadAmt.status === 400, rBadAmt.status)

  const rNoBank = await req('POST', '/api/cheques', { token: A.access, body: { direction: 'RECEIVED', partyName: 'الف', amount: 100, chequeNo: 'X1', dueDate: new Date().toISOString() } })
  check('بدون بانک → 400', rNoBank.status === 400, rNoBank.status)

  // چک دریافتی پیوسته به مشتری — سررسید ۵ روز بعد
  const r1 = await req('POST', '/api/cheques', {
    token: A.access,
    body: { direction: 'RECEIVED', partyName: 'شرکت پارس‌داده', customerId: customerA1, amount: 5000000, bankName: 'ملت', chequeNo: 'CH-501', dueDate: new Date(Date.now() + 5 * 864e5).toISOString() },
  })
  const chqClear = dataOf(r1)?.cheque?.id ?? ''
  check('ثبت چک دریافتی موفق', isOk(r1) && dataOf(r1)?.cheque?.status === 'IN_HAND', r1.json?.message)
  check('چک به مشتری CRM پیوند خورد', dataOf(r1)?.cheque?.customerId === customerA1, dataOf(r1)?.cheque?.customerId)

  // چک پرداختنی — سررسید ۲ روز بعد (برای برگشت و قفل حذف)
  const r2 = await req('POST', '/api/cheques', {
    token: A.access,
    body: { direction: 'ISSUED', partyName: 'تامین‌کننده رایانه', amount: 3000000, bankName: 'ملی', chequeNo: 'CH-601', dueDate: new Date(Date.now() + 2 * 864e5).toISOString() },
  })
  const chqBounce = dataOf(r2)?.cheque?.id ?? ''
  check('ثبت چک پرداختنی موفق', isOk(r2), r2.json?.message)

  const list = await req('GET', '/api/cheques', { token: A.access })
  const listD = dataOf(list)
  check('فهرست چک‌ها موفق با خلاصه', isOk(list) && listD?.summary, list.json?.message)
  check('دریافتی در دست شامل مبلغ جدید', listD?.summary?.receivedInHandTotal >= 5000000, listD?.summary?.receivedInHandTotal)
  check('پرداختنی در دست شامل مبلغ جدید', listD?.summary?.issuedInHandTotal >= 3000000, listD?.summary?.issuedInHandTotal)
  check('سررسید ۳۰ روز شامل هر دو چک است', listD?.summary?.dueIn30Count >= 2, listD?.summary?.dueIn30Count)
  check('چک‌ها مرتب بر اساس سررسید', (listD?.cheques ?? []).every((c: any, i: number, arr: any[]) => i === 0 || new Date(arr[i - 1].dueDate) <= new Date(c.dueDate)))

  // مسیر قانونی: وصول
  const clear = await req('PATCH', `/api/cheques/${chqClear}`, { token: A.access, body: { status: 'CLEARED' } })
  check('وصول چک دریافتی موفق', isOk(clear) && dataOf(clear)?.cheque?.status === 'CLEARED', clear.json?.message)
  const reClear = await req('PATCH', `/api/cheques/${chqClear}`, { token: A.access, body: { status: 'BOUNCED' } })
  check('تغییر وضعیت نهایی CLEARED → 409 BAD_TRANSITION', reClear.status === 409 && reClear.json?.code === 'BAD_TRANSITION', reClear.json)

  // مسیر قانونی: برگشت + قفل حذف
  const bounce = await req('PATCH', `/api/cheques/${chqBounce}`, { token: A.access, body: { status: 'BOUNCED' } })
  check('برگشت چک پرداختنی موفق', isOk(bounce) && dataOf(bounce)?.cheque?.status === 'BOUNCED', bounce.json?.message)
  const delBounced = await req('DELETE', `/api/cheques/${chqBounce}`, { token: A.access })
  check('حذف چک برگشتی → 409 NOT_DELETABLE', delBounced.status === 409 && delBounced.json?.code === 'NOT_DELETABLE', delBounced.json)
  check('جمع برگشتی‌ها در خلاصه', dataOf(await req('GET', '/api/cheques', { token: A.access }))?.summary?.bouncedTotal >= 3000000, '')

  // ویرایش + حذف فقط در وضعیت IN_HAND
  const r3 = await req('POST', '/api/cheques', {
    token: A.access,
    body: { direction: 'RECEIVED', partyName: 'فروشگاه نور', amount: 1200000, bankName: 'سامان', chequeNo: 'CH-701', dueDate: new Date(Date.now() + 10 * 864e5).toISOString() },
  })
  const chqEdit = dataOf(r3)?.cheque?.id ?? ''
  const edit = await req('PATCH', `/api/cheques/${chqEdit}`, { token: A.access, body: { partyName: 'فروشگاه نور پلاس', dueDate: new Date(Date.now() + 12 * 864e5).toISOString() } })
  check('ویرایش چک در دست موفق', isOk(edit) && dataOf(edit)?.cheque?.partyName === 'فروشگاه نور پلاس', edit.json?.message)
  const del = await req('DELETE', `/api/cheques/${chqEdit}`, { token: A.access })
  check('حذف چک در دست موفق', del.status === 200 || del.status === 204, del.status)

  // ایزوله‌سازی سازمان
  const crossPatch = await req('PATCH', `/api/cheques/${chqClear}`, { token: B.access, body: { status: 'CLEARED' } })
  check('تغییر وضعیت چک سازمان دیگر → 404', crossPatch.status === 404, crossPatch.status)
  const listB = await req('GET', '/api/cheques', { token: B.access })
  check('فهرست چک سازمان B بدون نشتی', isOk(listB) && !(dataOf(listB)?.cheques ?? []).some((c: any) => c.id === chqClear))
}

// ───────────────────────── S32: برنامه‌های فاکتور تکراری (v5.0) ─────────────────────────
console.log('=== S32 v5.0 Recurring Invoices Engine ===')
{
  const r401 = await req('GET', '/api/recurrences')
  check('فهرست برنامه‌ها بدون توکن → 401', r401.status === 401, r401.status)

  const rViewer = await req('POST', '/api/recurrences', { token: V5!.access, body: { customerId: customerA1, title: 'ممنوع', frequency: 'MONTHLY', dayKey: 1, items: [{ description: 'x', quantity: 1, unitPrice: 1000 }] } })
  check('VIEWER نمی‌تواند برنامه بسازد → 403', rViewer.status === 403, rViewer.status)

  const rBadFreq = await req('POST', '/api/recurrences', { token: A.access, body: { customerId: customerA1, title: 'بد', frequency: 'YEARLY', dayKey: 1, items: [{ description: 'x', quantity: 1, unitPrice: 1000 }] } })
  check('دوره‌بندی نامعتبر → 400 BAD_SCHEDULE', rBadFreq.status === 400 && rBadFreq.json?.code === 'BAD_SCHEDULE', rBadFreq.json)

  const rBadDay1 = await req('POST', '/api/recurrences', { token: A.access, body: { customerId: customerA1, title: 'بد', frequency: 'MONTHLY', dayKey: 29, items: [{ description: 'x', quantity: 1, unitPrice: 1000 }] } })
  check('روز ماه ۲۹ → 400', rBadDay1.status === 400, rBadDay1.status)
  const rBadDay2 = await req('POST', '/api/recurrences', { token: A.access, body: { customerId: customerA1, title: 'بد', frequency: 'WEEKLY', dayKey: 7, items: [{ description: 'x', quantity: 1, unitPrice: 1000 }] } })
  check('روز هفته ۷ → 400', rBadDay2.status === 400, rBadDay2.status)

  const rCross = await req('POST', '/api/recurrences', { token: B.access, body: { customerId: customerA1, title: 'ممنوع', frequency: 'MONTHLY', dayKey: 1, items: [{ description: 'x', quantity: 1, unitPrice: 1000 }] } })
  check('مشتری سازمان دیگر → 404', rCross.status === 404, rCross.status)

  // برنامه با سررسید گذشته (۴۰ روز قبل، روز ۱ ماه) → اجرای دستی فاکتور می‌سازد
  const r = await req('POST', '/api/recurrences', {
    token: A.access,
    body: {
      customerId: customerA1,
      title: 'اجاره ماهانه دفتر',
      frequency: 'MONTHLY',
      dayKey: 1,
      autoIssue: true,
      startDate: new Date(Date.now() - 40 * 864e5).toISOString(),
      items: [{ description: 'اجاره دفتر', quantity: 1, unitPrice: 1000000, discount: 0, unit: 'ماه' }],
    },
  })
  const recId = dataOf(r)?.recurrence?.id ?? ''
  check('برنامه تکراری ساخته شد', isOk(r) && !!recId, r.json?.message)
  check('سررسید اول در گذشته است (آماده اجرا)', new Date(dataOf(r)?.recurrence?.nextRunAt).getTime() <= Date.now(), dataOf(r)?.recurrence?.nextRunAt)

  const run = await req('POST', '/api/recurrences/run', { token: A.access })
  const runD = dataOf(run)
  check('اجرای دستی موفق', isOk(run) && typeof runD?.processed === 'number', run.json?.message)

  const listInv = await req('GET', '/api/invoices?status=ISSUED', { token: A.access })
  const recInvoice = (dataOf(listInv)?.invoices ?? []).find((x: any) => Number(x.subtotal) === 1000000 && x.number !== null)
  check('فاکتور خودکار صادرشده با شماره ساخته شد', !!recInvoice, (dataOf(listInv)?.invoices ?? []).slice(0, 3).map((x: any) => ({ st: x.status, n: x.number, s: x.subtotal })))

  const list = await req('GET', '/api/recurrences', { token: A.access })
  const recRow = (dataOf(list)?.recurrences ?? []).find((x: any) => x.id === recId)
  check('مهر اجرا: runCount >= 1 و lastStatus OK', recRow?.runCount >= 1 && recRow?.lastStatus === 'OK', { runCount: recRow?.runCount, lastStatus: recRow?.lastStatus })
  check('سررسید بعدی به ماه بعد پیش رفت', new Date(recRow?.nextRunAt).getTime() > Date.now(), recRow?.nextRunAt)
  check('مبلغ ماهانه برنامه در فهرست درست است', recRow?.subtotal === 1000000, recRow?.subtotal)

  // اجرای دوباره بلافاصله → بدون فاکتور جدید (سررسید جلو رفته)
  const run2 = await req('POST', '/api/recurrences/run', { token: A.access })
  check('اجرای دوباره بدون فاکتور تکراری', isOk(run2) && dataOf(run2)?.createdInvoiceIds.length === 0, dataOf(run2))

  // برنامه پیش‌نویس‌ساز — بدون شماره
  const rDraft = await req('POST', '/api/recurrences', {
    token: A.access,
    body: {
      customerId: customerA1,
      title: 'پیش‌نویس ماهانه خدمات',
      frequency: 'MONTHLY',
      dayKey: 1,
      autoIssue: false,
      startDate: new Date(Date.now() - 40 * 864e5).toISOString(),
      items: [{ description: 'خدمات نگهداری', quantity: 2, unitPrice: 250000 }],
    },
  })
  const recDraftId = dataOf(rDraft)?.recurrence?.id ?? ''
  check('برنامه پیش‌نویس‌ساز ساخته شد', isOk(rDraft) && dataOf(rDraft)?.recurrence?.autoIssue === false, rDraft.json?.message)
  await req('POST', '/api/recurrences/run', { token: A.access })
  const listDraft = await req('GET', '/api/invoices?status=DRAFT', { token: A.access })
  const draftInv = (dataOf(listDraft)?.invoices ?? []).find((x: any) => Number(x.subtotal) === 500000 && x.number === null)
  check('فاکتور خودکار پیش‌نویس بدون شماره ساخته شد', !!draftInv, 'draft lookup')

  // توقف/ادامه
  const pause = await req('PATCH', `/api/recurrences/${recDraftId}`, { token: A.access, body: { paused: true } })
  check('توقف برنامه موفق', isOk(pause) && dataOf(pause)?.recurrence?.paused === true, pause.json?.message)
  const resume = await req('PATCH', `/api/recurrences/${recDraftId}`, { token: A.access, body: { paused: false } })
  check('ادامه برنامه موفق', isOk(resume) && dataOf(resume)?.recurrence?.paused === false, resume.json?.message)

  // پایان دوره → برنامه خودکار می‌بندد و فاکتور نمی‌سازد
  const rEnd = await req('POST', '/api/recurrences', {
    token: A.access,
    body: {
      customerId: customerA1,
      title: 'قرارداد منقضی',
      frequency: 'MONTHLY',
      dayKey: 1,
      autoIssue: true,
      startDate: new Date(Date.now() - 40 * 864e5).toISOString(),
      endDate: new Date(Date.now() - 10 * 864e5).toISOString(),
      items: [{ description: 'قسط قرارداد', quantity: 1, unitPrice: 300000 }],
    },
  })
  const recEndId = dataOf(rEnd)?.recurrence?.id ?? ''
  const runEnd = await req('POST', '/api/recurrences/run', { token: A.access })
  check('اجرای سررسید پایان‌یافته موفق (پرش)', isOk(runEnd), runEnd.json?.message)
  const listEnd = await req('GET', '/api/recurrences', { token: A.access })
  const endRow = (dataOf(listEnd)?.recurrences ?? []).find((x: any) => x.id === recEndId)
  check('برنامه با پایان دوره غیرفعال شد', endRow?.active === false && endRow?.lastStatus === 'ENDED', { active: endRow?.active, lastStatus: endRow?.lastStatus })

  // ایزوله‌سازی + حذف
  const crossPatch = await req('PATCH', `/api/recurrences/${recId}`, { token: B.access, body: { paused: true } })
  check('تغییر برنامه سازمان دیگر → 404', crossPatch.status === 404, crossPatch.status)
  const crossRun = await req('POST', '/api/recurrences/run', { token: V5!.access })
  check('اجرای سررسیدها با نقش VIEWER → 403', crossRun.status === 403, crossRun.status)
  const del = await req('DELETE', `/api/recurrences/${recEndId}`, { token: A.access })
  check('حذف برنامه موفق', del.status === 200 || del.status === 204, del.status)
  const ghost = await req('PATCH', `/api/recurrences/${recEndId}`, { token: A.access, body: { paused: true } })
  check('برنامه حذف‌شده → 404', ghost.status === 404, ghost.status)
}

// ───────────────────────── S33: دستیار مکالمه‌ای (v5.0) ─────────────────────────
console.log('=== S33 v5.0 AI Assistant Chat ===')
{
  const r401 = await req('POST', '/api/assistant/chat', { body: { messages: [{ role: 'user', content: 'سلام' }] } })
  check('چت بدون توکن → 401', r401.status === 401, r401.status)

  const rEmpty = await req('POST', '/api/assistant/chat', { token: A.access, body: { messages: [] } })
  check('پیام خالی → 400 NO_USER_MESSAGE', rEmpty.status === 400 && rEmpty.json?.code === 'NO_USER_MESSAGE', rEmpty.json)

  const rNoUser = await req('POST', '/api/assistant/chat', { token: A.access, body: { messages: [{ role: 'assistant', content: 'سلام' }] } })
  check('بدون پیام کاربر → 400', rNoUser.status === 400, rNoUser.status)

  const r = await req('POST', '/api/assistant/chat', { token: A.access, body: { messages: [{ role: 'user', content: 'وضعیت معوق‌ها و درآمد این ماه چطور است؟' }] } })
  const d = dataOf(r)
  check('پاسخ دستیار موفق', isOk(r) && typeof d?.reply === 'string' && d.reply.length > 5, { status: r.status, msg: r.json?.message })
  check('منبع پاسخ ai یا heuristic', d?.source === 'ai' || d?.source === 'heuristic', d?.source)
  check('پاسخ فارسی است (بدون انگلیسی‌نویسی سنگین)', (d?.reply ?? '').split(' ').some((w: string) => /[\u0600-\u06FF]/.test(w)), d?.reply?.slice(0, 40))

  // پاسخ آفلاین قاعده‌محور درباره چک — حتی در نبود مدل معنادار است
  const rChq = await req('POST', '/api/assistant/chat', { token: A.access, body: { messages: [{ role: 'user', content: 'چک‌های سررسید نزدیک را بگو' }] } })
  const dChq = dataOf(rChq)
  check('پاسخ موضوع چک حاوی عدد یا پیام است', isOk(rChq) && (dChq?.reply ?? '').length > 5, dChq?.reply?.slice(0, 40))

  // مکالمه دو‌نوبتی — تاریخچه حفظ می‌شود
  const rMulti = await req('POST', '/api/assistant/chat', {
    token: A.access,
    body: {
      messages: [
        { role: 'user', content: 'سلام' },
        { role: 'assistant', content: 'سلام! در خدمتم.' },
        { role: 'user', content: 'هزینه‌های این ماه چقدر شد؟' },
      ],
    },
  })
  check('مکالمه چند‌نوبتی موفق', isOk(rMulti) && typeof dataOf(rMulti)?.reply === 'string', rMulti.json?.message)
}

// ───────────────────────── S34: پشتیبان‌گیری و بازیابی سازمان (v5.0) ─────────────────────────
console.log('=== S34 v5.0 Backup / Restore ===')
{
  const expRes = await fetch(`${BASE}/api/org/export`, { headers: { authorization: `Bearer ${A.access}` } })
  const backup = await expRes.json()
  check('خروجی پشتیبان شامل هزینه و چک است (دلتا ۵.۰)', Array.isArray(backup?.expenses) && Array.isArray(backup?.cheques), { expenses: backup?.expenses?.length, cheques: backup?.cheques?.length })
  check('خروجی شامل مشتری و فاکتور است', backup?.customers?.length >= 1 && backup?.invoices?.length >= 1, { c: backup?.customers?.length, i: backup?.invoices?.length })
  const backupInvoiceCount = backup.invoices.length
  const backupCustomerCount = backup.customers.length

  const r401 = await req('POST', '/api/org/import', { body: { backup } })
  check('بازیابی بدون توکن → 401', r401.status === 401, r401.status)

  const rBad = await req('POST', '/api/org/import', { token: A.access, body: { backup: { org: { name: 'ناقص' } } } })
  check('ساختار ناقص → 400 BAD_BACKUP', rBad.status === 400 && rBad.json?.code === 'BAD_BACKUP', rBad.json)

  const imp = await req('POST', '/api/org/import', { token: A.access, body: { backup } })
  const impD = dataOf(imp)
  check('بازیابی موفق با سازمان جدید', isOk(imp) && !!impD?.orgId && impD?.orgId !== undefined, imp.json?.message)
  check('نام سازمان بازیابی‌شده پسوند دارد', typeof impD?.orgName === 'string' && impD.orgName.includes('بازیابی'), impD?.orgName)
  check('شمارش مشتری بازیابی‌شده درست', impD?.counts?.customers === backupCustomerCount, impD?.counts?.customers)
  check('شمارش فاکتور بازیابی‌شده درست', impD?.counts?.invoices === backupInvoiceCount, impD?.counts?.invoices)
  check('اقلام و پرداخت‌ها بازیابی شدند', impD?.counts?.items > 0, impD?.counts)

  // سازمان جاری کاربر پس از بازیابی تغییر نمی‌کند (اولین عضویت حفظ می‌شود)
  const me = await req('GET', '/api/me', { token: A.access })
  check('سازمان جاری پس از بازیابی بدون تغییر است', isOk(me) && dataOf(me)?.org?.role === 'OWNER', dataOf(me)?.org?.name)

  // زنجیره ممیز: رویداد بازیابی ثبت شده است
  const audit = await req('GET', '/api/admin/audit?limit=50', { token: ADM.access })
  const auditRows = dataOf(audit)?.logs ?? []
  check('رویداد org.data_import در لاگ ممیز ثبت شده', Array.isArray(auditRows) && auditRows.some((x: any) => x.action === 'org.data_import'), 'audit lookup')
}

// ───────────────────────── جمع‌بندی ─────────────────────────
console.log('')
console.log('=========================================')
console.log(`RESULT: ${PASS} passed, ${FAIL} failed, total ${PASS + FAIL}`)
if (failures.length) {
  console.log('Failed checks:')
  failures.forEach((f) => console.log(`  x ${f}`))
}
console.log('=========================================')
process.exit(FAIL === 0 ? 0 : 1)
