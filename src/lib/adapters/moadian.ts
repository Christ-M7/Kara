// لایه انتزاع اتصال به سامانه مؤدیان (دلتا ۲.۱ — بخش جدید ۱)
// در MVP از آداپتر Mock استفاده می‌شود؛ در فاز عملیاتی آداپتر «واسط دارای مجوز»
// جایگزین می‌شود بدون تغییر در فراخوان‌ها (Adapter Pattern).
// چک‌لیست انتخاب واسط دارای مجوز: SLA مکتوب، بند خروج (Exit Plan)،
// کارمزد شفاف، sandbox قابل تست، مجوز رسمی سازمان امور مالیاتی.

export type MoadianPayload = {
  invoiceNumber: number
  customerName: string
  subtotal: number
  taxAmount: number
  total: number
  issueDate: Date
}

export type MoadianResult = { ref: string; status: 'ACCEPTED' | 'PENDING' }

export interface MoadianAdapter {
  readonly name: string
  sendInvoice(payload: MoadianPayload): Promise<MoadianResult>
}

class MockMoadianAdapter implements MoadianAdapter {
  readonly name = 'MOCK'
  async sendInvoice(payload: MoadianPayload): Promise<MoadianResult> {
    const ref = `MZ${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 900 + 100)}`
    console.log(`[moadian-mock] فاکتور شماره ${payload.invoiceNumber} با کد رهگیری ${ref} شبیه‌سازی شد`)
    return { ref, status: 'ACCEPTED' }
  }
}

export function getMoadianAdapter(): MoadianAdapter {
  const provider = process.env.MOADIAN_ADAPTER ?? 'mock'
  switch (provider) {
    case 'mock':
    default:
      return new MockMoadianAdapter()
  }
}
