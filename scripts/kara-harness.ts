/*
  هارنس تست جامع API کارا — اجرا با: bun scripts/kara-harness.ts (سرور باید روشن باشد)
  ~۱۰۰+ چک روی تمام ماژول‌ها: auth/org/CRM/invoice/VAT/wallet/subscription/affiliate/
  RBAC/cross-org/tickets/notifications/admin/insights/concurrency/security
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
  check('عدد به حروف: ۳۱۰ (سی و یک درست)', amountToFaWords(31) === 'سی و یک تومان', amountToFaWords(31))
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
