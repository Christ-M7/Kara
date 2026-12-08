// دود-تست موتور بصری نسخه ۶.۰ — اجرا: bun scripts/v6-smoke.ts (سرور روشن باشد)
// پوشش: /api/reports/charts (ساختار کامل داده) + series12 گزارش VAT + قواعد انسجام ریاضی
import { readFile } from 'node:fs/promises'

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

async function req(method: string, path: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (token) headers.authorization = `Bearer ${token}`
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let json: any = null
  try {
    json = JSON.parse(text)
  } catch {}
  return { status: res.status, json, text }
}

// ─── بازیگر تازه با داده کامل ───
const phone = '0936' + String(Math.floor(1000000 + Math.random() * 8999999))
await req('POST', '/api/auth/otp', undefined, { phone })
await new Promise((r) => setTimeout(r, 600))
const log = await readFile('dev.log', 'utf8')
const match = [...log.matchAll(/برای (\d{11}): (\d{6})/g)]
const last = match[match.length - 1]
if (!last || last[1] !== phone) {
  console.error('V6-FAIL: otp code not found')
  process.exit(1)
}
const verify = await req('POST', '/api/auth/verify', undefined, { phone, code: last[2] })
const token = verify.json?.data?.accessToken
check('ورود موفق بازیگر', Boolean(token))

await req('POST', '/api/auth/org', token, { name: 'سازمان موتور بصری' })
const cust = await req('POST', '/api/crm/customers', token, { name: 'مشتری نمودار', phone: '09121112233' })
const customerId = cust.json?.data?.customer?.id
check('ثبت مشتری', Boolean(customerId))

// سه فاکتور: یکی صادرشده امروز، یکی پرداخت‌شده امروز، یکی سررسید گذشته معوق
const inv1 = await req('POST', '/api/invoices', token, {
  customerId,
  items: [{ description: 'خدمات امروز', quantity: 1, unitPrice: 1000000 }],
})
const inv1Id = inv1.json?.data?.invoice?.id
const issue1 = await req('POST', `/api/invoices/${inv1Id}/issue`, token)
check('صدور فاکتور ۱', issue1.status === 200)

const inv2 = await req('POST', '/api/invoices', token, {
  customerId,
  items: [{ description: 'پرداخت امروز', quantity: 2, unitPrice: 500000 }],
})
const inv2Id = inv2.json?.data?.invoice?.id
await req('POST', `/api/invoices/${inv2Id}/issue`, token)
const pay2 = await req('POST', `/api/invoices/${inv2Id}/pay`, token, { method: 'CASH' })
check('پرداخت فاکتور ۲', pay2.status === 200)

const inv3 = await req('POST', '/api/invoices', token, {
  customerId,
  items: [{ description: 'معوق قدیمی', quantity: 1, unitPrice: 2000000 }],
  dueDate: new Date(Date.now() - 40 * 864e5).toISOString(),
})
const inv3Id = inv3.json?.data?.invoice?.id
await req('POST', `/api/invoices/${inv3Id}/issue`, token)
check('صدور فاکتور معوق ۳', inv3.status === 200 && issue1.status === 200)

// ─── تست /api/reports/charts ───
const charts = await req('GET', '/api/reports/charts', token)
check('موتور نمودار → 200', charts.status === 200 && charts.json?.ok === true)
const c = charts.json?.data ?? {}

check('daily30 دقیقاً ۳۰ نقطه', Array.isArray(c.daily30) && c.daily30.length === 30, c.daily30?.length)
check('monthly12 دقیقاً ۱۲ نقطه', Array.isArray(c.monthly12) && c.monthly12.length === 12, c.monthly12?.length)
check('daily30 دارای برچسب فارسی', typeof c.daily30?.[29]?.label === 'string' && c.daily30[29].label.length > 0)
check('monthly12 دارای نرخ وصول یا null', c.monthly12?.every((m: any) => m.collectionPct === null || typeof m.collectionPct === 'number'))
check('monthly12 دارای درصد تغییر یا null', c.monthly12?.every((m: any) => m.deltaPct === null || typeof m.deltaPct === 'number'))

// انسجام ریاضی: پرداخت امروز در daily30 آخر دیده می‌شود
const todayPaid = c.daily30?.[29]?.paid ?? -1
check('پرداخت امروز در daily30 دیده می‌شود', todayPaid >= 1000000, todayPaid)

// وضعیت‌ها: فاکتور معوق ISSUED + PAID دیده می‌شوند
const stIssued = (c.statusCounts ?? []).find((s: any) => s.status === 'ISSUED')
const stPaid = (c.statusCounts ?? []).find((s: any) => s.status === 'PAID')
check('statusCounts شامل ISSUED', stIssued?.count >= 1, stIssued)
check('statusCounts شامل PAID', stPaid?.count >= 1, stPaid)
check('statusCounts دارای جمع مبلغ', typeof stPaid?.total === 'number' && stPaid.total > 0)

// KPIها
check('kpis.unpaidCount ≥ ۱ (فاکتور معوق)', c.kpis?.unpaidCount >= 1, c.kpis?.unpaidCount)
check('kpis.overdueTotal ≥ ۲٬۰۰۰٬۰۰۰', c.kpis?.overdueTotal >= 2000000, c.kpis?.overdueTotal)
check('kpis.overdueCount ≥ ۱', c.kpis?.overdueCount >= 1, c.kpis?.overdueCount)
check('kpis.paid30d شامل پرداخت امروز', c.kpis?.paid30d >= 1000000, c.kpis?.paid30d)
check('kpis.avgDaysToPay عدد یا null', c.kpis?.avgDaysToPay === null || typeof c.kpis?.avgDaysToPay === 'number')
check('kpis.collectionRatePct عدد یا null', c.kpis?.collectionRatePct === null || typeof c.kpis?.collectionRatePct === 'number')
check('kpis.bestMonthLabel رشته یا null', c.kpis?.bestMonthLabel === null || typeof c.kpis?.bestMonthLabel === 'string')

// سنی — فاکتور ۴۰ روز معوق در سبد ۳۱-۶۰
check('aging: معوق ۴۰ روزه در سبد d31_60', (c.aging?.totals?.d31_60 ?? 0) >= 2000000, c.aging?.totals)
check('aging: grandTotal جمع درست', c.aging?.grandTotal === (c.aging?.totals?.current ?? 0) + (c.aging?.totals?.d1_30 ?? 0) + (c.aging?.totals?.d31_60 ?? 0) + (c.aging?.totals?.d61_90 ?? 0) + (c.aging?.totals?.d90plus ?? 0))
check('aging.top شامل مشتری', (c.aging?.top ?? []).length >= 1 && c.aging.top[0].name === 'مشتری نمودار')

// پیش‌بینی
check('forecast.scenarios سه افق', Array.isArray(c.forecast?.scenarios) && c.forecast.scenarios.length === 3)
check('forecast سناریوها صعودی', c.forecast?.scenarios?.every((s: any) => s.pessimistic <= s.expected && s.expected <= s.optimistic))
check('forecast روایت فارسی', Array.isArray(c.forecast?.narrative))

// مالیات ۱۲ ماهه — فاکتور صادرشده امروز باید در ماه جاری دیده شود
const vat = await req('GET', `/api/reports/vat?month=${new Date().toISOString().slice(0, 7)}`, token)
check('VAT گزارش → 200', vat.status === 200)
check('VAT دارای series12', Array.isArray(vat.json?.data?.series12) && vat.json.data.series12.length === 12)
const vatCur = (vat.json?.data?.series12 ?? []).find((s: any) => s.key === new Date().toISOString().slice(0, 7))
check('VAT: مالیات فاکتور امروز در سری دیده می‌شود', (vatCur?.taxSum ?? 0) > 0, vatCur)

// دسترسی بدون توکن
const noAuth = await req('GET', '/api/reports/charts')
check('بدون توکن → 401', noAuth.status === 401)

// ─── امنیت چندمستأجری: بازیگر دوم نمی‌داند سازمان اول چه دارد ───
const phone2 = '0936' + String(Math.floor(1000000 + Math.random() * 8999999))
await req('POST', '/api/auth/otp', undefined, { phone: phone2 })
await new Promise((r) => setTimeout(r, 400))
const log2 = await readFile('dev.log', 'utf8')
const m2 = [...log2.matchAll(/برای (\d{11}): (\d{6})/g)].filter((m) => m[1] === phone2)
const v2 = await req('POST', '/api/auth/verify', undefined, { phone: phone2, code: m2[m2.length - 1]?.[2] })
const token2 = v2.json?.data?.accessToken
await req('POST', '/api/auth/org', token2, { name: 'سازمان ایزوله نمودار' })
const iso = await req('GET', '/api/reports/charts', token2)
const isoData = iso.json?.data
check('ایزوله‌سازی: پرداخت سازمان اول دیده نمی‌شود', (isoData?.kpis?.paid30d ?? -1) === 0, isoData?.kpis?.paid30d)
check('ایزوله‌سازی: daily30 صفر است', (isoData?.daily30 ?? []).every((d: any) => d.paid === 0 && d.issued === 0))

console.log('=========================================')
console.log(`V6 RESULT: ${PASS} passed, ${FAIL} failed, total ${PASS + FAIL}`)
if (failures.length > 0) console.log('FAILED:', failures.join(' | '))
console.log('=========================================')
process.exit(FAIL > 0 ? 1 : 0)
