// دود-تست سریع APIهای نسخه ۵.۰ — اجرا: bun scripts/v5-smoke.ts (سرور روشن باشد)
import { readFile } from 'node:fs/promises'

const BASE = 'http://localhost:3000'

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

const phone = '0936' + String(Math.floor(1000000 + Math.random() * 8999999))

// ۱) OTP
await req('POST', '/api/auth/otp', undefined, { phone: phone })
await new Promise((r) => setTimeout(r, 600))
const log = await readFile('dev.log', 'utf8')
const match = [...log.matchAll(/برای (\d{11}): (\d{6})/g)]
const last = match[match.length - 1]
if (!last || last[1] !== phone) {
  console.error('SMOKE-FAIL: otp code not found')
  process.exit(1)
}
const verify = await req('POST', '/api/auth/verify', undefined, { phone, code: last[2] })
const token = verify.json?.data?.accessToken
if (!token) {
  console.error('SMOKE-FAIL: no token', verify.status, verify.json?.message)
  process.exit(1)
}

// ۲) ساخت سازمان
const orgRes = await req('POST', '/api/auth/org', token, { name: 'سازمان دودتست ۵.۰' })
if (orgRes.status !== 200) {
  console.error('SMOKE-FAIL: org', orgRes.status, orgRes.json?.message)
  process.exit(1)
}

// ۳) مشتری
const cust = await req('POST', '/api/crm/customers', token, { name: 'مشتری دود', phone: '09121110000' })
const customerId = cust.json?.data?.customer?.id
console.log('customer:', cust.status, customerId ?? JSON.stringify(cust.json))

// ۴) فاکتور با تخفیف خطی
const inv = await req('POST', '/api/invoices', token, {
  customerId,
  items: [
    { description: 'خدمات طراحی', quantity: 2, unitPrice: 500000, discount: 10, unit: 'ساعت' },
    { description: 'مشاوره', quantity: 1, unitPrice: 300000 },
  ],
})
console.log('invoice w/ discount:', inv.status, JSON.stringify({
  subtotal: inv.json?.data?.invoice?.subtotal,
  tax: inv.json?.data?.invoice?.taxAmount,
  total: inv.json?.data?.invoice?.total,
  items: inv.json?.data?.invoice?.items?.map((i: any) => ({ d: i.discount, u: i.unit, t: i.total })),
}))
const invoiceId = inv.json?.data?.invoice?.id

// ۵) صدور → برای گزارش مالیات
const issue = await req('POST', `/api/invoices/${invoiceId}/issue`, token)
console.log('issue:', issue.status)
const pay = await req('POST', `/api/invoices/${invoiceId}/pay`, token, { method: 'CASH', amount: inv.json?.data?.invoice?.total })
console.log('pay:', pay.status, JSON.stringify(pay.json?.data ?? pay.json?.message))

// ۶) گزارش مالیات (ماه جاری)
const nowKey = new Date().toISOString().slice(0, 7)
const vat = await req('GET', `/api/reports/vat?month=${nowKey}`, token)
console.log('vat:', vat.status, JSON.stringify(vat.json?.data?.summary ?? vat.json?.message))
const vatCsv = await fetch(`${BASE}/api/reports/vat/csv?month=${nowKey}`, { headers: { authorization: `Bearer ${token}` } })
console.log('vat csv:', vatCsv.status, (await vatCsv.text()).slice(0, 120).replace(/\n/g, ' | '))

// ۷) هزینه + سود و زیان
const exp = await req('POST', '/api/expenses', token, { title: 'اجاره دفتر', category: 'RENT', amount: 2000000, spentAt: new Date().toISOString() })
console.log('expense:', exp.status, exp.json?.data?.expense?.amount ?? exp.json?.message)
const expBad = await req('POST', '/api/expenses', token, { title: 'بد', category: 'NOPE', amount: 100 })
console.log('expense bad category:', expBad.status, expBad.json?.code)
const pnl = await req('GET', `/api/reports/pnl?month=${nowKey}`, token)
console.log('pnl:', pnl.status, JSON.stringify(pnl.json?.data?.summary ?? pnl.json?.message))

// ۸) چک‌ها
const chq = await req('POST', '/api/cheques', token, { direction: 'RECEIVED', partyName: 'شرکت الف', amount: 5000000, bankName: 'ملت', chequeNo: 'CH-101', dueDate: new Date(Date.now() + 5 * 864e5).toISOString(), customerId })
console.log('cheque:', chq.status, chq.json?.data?.cheque?.id ?? chq.json?.message)
const chqId = chq.json?.data?.cheque?.id
const chqClear = await req('PATCH', `/api/cheques/${chqId}`, token, { status: 'CLEARED' })
console.log('cheque clear:', chqClear.status, chqClear.json?.data?.cheque?.status ?? chqClear.json?.message)
const chqReClear = await req('PATCH', `/api/cheques/${chqId}`, token, { status: 'BOUNCED' })
console.log('cheque illegal transition:', chqReClear.status, chqReClear.json?.code)
const chqBounced = await req('POST', '/api/cheques', token, { direction: 'ISSUED', partyName: 'تامین‌کننده ب', amount: 3000000, bankName: 'ملی', chequeNo: 'CH-200', dueDate: new Date(Date.now() + 2 * 864e5).toISOString() })
const chq2 = chqBounced.json?.data?.cheque?.id
const chqBounce = await req('PATCH', `/api/cheques/${chq2}`, token, { status: 'BOUNCED' })
console.log('cheque bounce:', chqBounce.status, chqBounce.json?.data?.cheque?.status)
const chqDel = await req('DELETE', `/api/cheques/${chq2}`, token)
console.log('cheque delete bounced → 409:', chqDel.status)
const chqList = await req('GET', '/api/cheques', token)
console.log('cheque summary:', JSON.stringify(chqList.json?.data?.summary))

// ۹) تکراری‌ها
const recPast = await req('POST', '/api/recurrences', token, {
  customerId, title: 'اجاره ماهانه', frequency: 'MONTHLY', dayKey: 1, autoIssue: true,
  startDate: new Date(Date.now() - 40 * 864e5).toISOString(), items: [{ description: 'اجاره دفتر', quantity: 1, unitPrice: 1000000, discount: 0 }],
})
console.log('recurrence create:', recPast.status, recPast.json?.data?.recurrence?.nextRunAt ?? recPast.json?.message)
const recId = recPast.json?.data?.recurrence?.id
const run = await req('POST', '/api/recurrences/run', token)
console.log('recurrence run:', run.status, JSON.stringify(run.json?.data ?? run.json?.message))
const recBad = await req('POST', '/api/recurrences', token, { customerId, title: 'بد', frequency: 'YEARLY', dayKey: 1, items: [{ description: 'x', quantity: 1, unitPrice: 1 }] })
console.log('recurrence bad frequency:', recBad.status, recBad.json?.code)
const recList = await req('GET', '/api/recurrences', token)
console.log('recurrence list:', recList.status, recList.json?.data?.recurrences?.length, 'subtotal:', recList.json?.data?.recurrences?.[0]?.subtotal)
const recPause = await req('PATCH', `/api/recurrences/${recId}`, token, { paused: true })
console.log('recurrence pause:', recPause.status, recPause.json?.data?.recurrence?.paused)
const recDel = await req('DELETE', `/api/recurrences/${recId}`, token)
console.log('recurrence delete:', recDel.status)

// ۱۰) دستیار مکالمه‌ای
const chat = await req('POST', '/api/assistant/chat', token, { messages: [{ role: 'user', content: 'وضعیت معوق‌ها چطور است؟' }] })
console.log('chat:', chat.status, chat.json?.data?.source, '→', (chat.json?.data?.reply ?? chat.json?.message ?? '').slice(0, 80))
const chatEmpty = await req('POST', '/api/assistant/chat', token, { messages: [] })
console.log('chat empty:', chatEmpty.status, chatEmpty.json?.code)

// ۱۱) خروجی/بازیابی
const exp2 = await fetch(`${BASE}/api/org/export`, { headers: { authorization: `Bearer ${token}` } })
const backup = await exp2.json()
console.log('export:', exp2.status, 'customers:', backup?.customers?.length, 'expenses:', backup?.expenses?.length, 'cheques:', backup?.cheques?.length)
const imp = await req('POST', '/api/org/import', token, { backup })
console.log('import:', imp.status, JSON.stringify(imp.json?.data?.counts ?? imp.json))
const impBad = await req('POST', '/api/org/import', token, { backup: { org: { name: 'x' } } })
console.log('import bad shape:', impBad.status, impBad.json?.code)

console.log('SMOKE-DONE')

// مارکر ماژول — فعال‌سازی top-level await از دید TypeScript
export {}
