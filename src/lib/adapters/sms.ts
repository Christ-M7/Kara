// آداپتر پیامک — در اسکلت از Console استفاده می‌شود.
// در نسخه عملیاتی: کاوه‌نگار + fallback ملی‌پیامک با همین interface.

export interface SmsAdapter {
  readonly name: string
  sendOtp(phone: string, code: string): Promise<void>
}

class ConsoleSmsAdapter implements SmsAdapter {
  readonly name = 'CONSOLE'
  async sendOtp(phone: string, code: string) {
    console.log(`[sms-mock] کد ورود «کارا» برای ${phone}: ${code} (اعتبار: ۲ دقیقه)`)
  }
}

export function getSmsAdapter(): SmsAdapter {
  const provider = process.env.SMS_ADAPTER ?? 'console'
  switch (provider) {
    case 'console':
    default:
      return new ConsoleSmsAdapter()
  }
}
