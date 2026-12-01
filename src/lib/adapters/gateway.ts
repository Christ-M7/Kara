// آداپتر درگاه پرداخت با failover (دلتا ۲.۱)
// ترتیب گیت‌وی‌ها از متغیر محیطی PAYMENT_GATEWAYS خوانده می‌شود
// (پیش‌فرض: به‌پرداخت → زرین‌پال → آیدی‌پی؛ مطابق الزام شاپرک هر پرداخت فقط از یک درگاه نهایی می‌شود).
// در این اسکلت سه شبیه‌ساز پیاده‌سازی شده‌اند؛ interface برای گیت‌وی واقعی آماده است.

export interface GatewayAttempt {
  gateway: string
  label: string
  ok: boolean
  error?: string
  at: string
}

export interface GatewayResult {
  ok: boolean
  gateway?: string
  gatewayLabel?: string
  attempts: GatewayAttempt[]
}

export interface GatewayAdapter {
  readonly name: string
  readonly label: string
  // آغاز پرداخت — در نسخه عملیاتی: توکن/URL ریدایرکت برمی‌گرداند
  initiate(ctx: { amount: number; gatewayRef: string }): Promise<{ ok: boolean; error?: string }>
}

// شبیه‌ساز قطعی: رفتار بر اساس hash شناسه پرداخت تا failover قابل پیش‌بینی و تست باشد
function deterministicSuccess(gatewayRef: string, salt: string): boolean {
  let sum = 0
  for (const ch of (gatewayRef + salt)) sum = (sum * 31 + ch.charCodeAt(0)) % 97
  return sum % 5 !== 0 // ~۲۰٪ شکست برای نمایش failover واقعی
}

class MockBehpardakht implements GatewayAdapter {
  readonly name = 'behpardakht'
  readonly label = 'به‌پرداخت ملت'
  async initiate({ amount, gatewayRef }: { amount: number; gatewayRef: string }) {
    if (amount <= 0) return { ok: false, error: 'مبلغ نامعتبر برای درگاه' }
    if (!deterministicSuccess(gatewayRef, 'bh')) return { ok: false, error: 'درگاه به‌پرداخت پاسخ نداد (شبیه‌ساز)' }
    return { ok: true }
  }
}

class MockZarinpal implements GatewayAdapter {
  readonly name = 'zarinpal'
  readonly label = 'زرین‌پال'
  async initiate({ amount, gatewayRef }: { amount: number; gatewayRef: string }) {
    if (amount > 50_000_000) return { ok: false, error: 'مبلغ بیش از سقف درگاه زرین‌پال' }
    if (!deterministicSuccess(gatewayRef, 'zp')) return { ok: false, error: 'درگاه زرین‌پال خطای ۵xx داد (شبیه‌ساز)' }
    return { ok: true }
  }
}

class MockIdpay implements GatewayAdapter {
  readonly name = 'idpay'
  readonly label = 'آیدی‌پی'
  async initiate({ amount }: { amount: number; gatewayRef: string }) {
    if (amount <= 0) return { ok: false, error: 'مبلغ نامعتبر برای درگاه' }
    return { ok: true } // آخرین حلقه زنجیره — همیشه در دسترس
  }
}

const ADAPTERS: Record<string, GatewayAdapter> = {
  behpardakht: new MockBehpardakht(),
  zarinpal: new MockZarinpal(),
  idpay: new MockIdpay(),
}

export function getGatewayChain(): GatewayAdapter[] {
  const raw = (process.env.PAYMENT_GATEWAYS ?? 'behpardakht,zarinpal,idpay')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const chain = raw.map((name) => ADAPTERS[name]).filter(Boolean)
  return chain.length > 0 ? chain : [ADAPTERS.idpay]
}

// تلاش زنجیره‌ای: اولین درگاه موفق انتخاب می‌شود؛ همه تلاش‌ها ثبت می‌شوند
export async function initiateWithFailover(amount: number, gatewayRef: string): Promise<GatewayResult> {
  const attempts: GatewayAttempt[] = []
  for (const adapter of getGatewayChain()) {
    try {
      const result = await adapter.initiate({ amount, gatewayRef })
      attempts.push({ gateway: adapter.name, label: adapter.label, ok: result.ok, error: result.error, at: new Date().toISOString() })
      if (result.ok) {
        return { ok: true, gateway: adapter.name, gatewayLabel: adapter.label, attempts }
      }
    } catch (error) {
      attempts.push({
        gateway: adapter.name,
        label: adapter.label,
        ok: false,
        error: error instanceof Error ? error.message : 'خطای ناشناخته درگاه',
        at: new Date().toISOString(),
      })
    }
  }
  return { ok: false, attempts }
}

export const GATEWAY_LABELS: Record<string, string> = {
  MOCK_GATEWAY: 'شبیه‌ساز درگاه',
  behpardakht: 'به‌پرداخت ملت',
  zarinpal: 'زرین‌پال',
  idpay: 'آیدی‌پی',
}
