// ─────────────────────────────────────────────────────────────────────────────
// موتور هوشمند کارا (نسخه ۹.۰) — توابع محض بدون وابستگی خارجی
// هر تابع این فایل باید:
//  ۱) کاملاً قطعی باشد (بدون Date.now / Math.random / fetch) تا در harness تست‌پذیر باشد
//  ۲) هم روی سرور و هم روی کلاینت قابل استفاده باشد (بدون import سرور/کلاینت)
// قرارداد نام‌ها: ورودی و خروجی عدد؛ مبالغ به تومان.
// ─────────────────────────────────────────────────────────────────────────────

// ─── نام ماه‌های شمسی — برچسب ثابت رادار فصلی‌بودن ───
export const JALALI_MONTHS_FA = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const

// شماره ماه شمسی تاریخ — با کش روزانه (فراخوان Intl پرهزینه است)
// فرمت خروجی Intl با تقویم persian در محیط Node/Bun: عدد ۱ تا ۱۲ لاتین
const jMonthFmt = (() => {
  try {
    return new Intl.DateTimeFormat('en-US-u-ca-persian', { month: 'numeric' })
  } catch {
    return null
  }
})()

const jMonthCache = new Map<string, number>()

/** شماره ماه شمسی (۱ تا ۱۲) — تاریخ نامعتبر → ۰ (نادیده گرفته می‌شود) */
export function jalaliMonthNum(d: Date): number {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return 0
  const key = d.toISOString().slice(0, 10)
  const cached = jMonthCache.get(key)
  if (cached !== undefined) return cached
  if (!jMonthFmt) return 0
  try {
    const parts = jMonthFmt.formatToParts(d)
    const m = parts.find((p) => p.type === 'month')
    const n = m ? Number(m.value.replace(/[^\d]/g, '')) : 0
    if (n >= 1 && n <= 12) {
      jMonthCache.set(key, n)
      return n
    }
    return 0
  } catch {
    return 0
  }
}

// ─── تشخیص ناهنجاری آماری — z-score روی سری ماهانه/روزانه ───
// آستانه پیش‌فرض ۱.۸: خطای نوع اول پایین و حساسیت کافی برای داده‌های کسب‌وکار کوچک.
// حداقل ۴ نقطه — با داده کمتر، هر «ناهنجاری» عملاً نویز است.
export type AnomalyFlag = { index: number; z: number; kind: 'spike' | 'drop' }

export function zScoreFlags(values: number[], threshold = 1.8, minPoints = 4): AnomalyFlag[] {
  const clean = values.filter((v) => Number.isFinite(v))
  if (clean.length < minPoints) return []
  const mean = clean.reduce((a, v) => a + v, 0) / clean.length
  const variance = clean.reduce((a, v) => a + (v - mean) * (v - mean), 0) / clean.length
  const std = Math.sqrt(variance)
  if (std <= 0) return []
  const out: AnomalyFlag[] = []
  values.forEach((v, index) => {
    if (!Number.isFinite(v)) return
    const z = (v - mean) / std
    if (Math.abs(z) >= threshold) out.push({ index, z: Math.round(z * 100) / 100, kind: z > 0 ? 'spike' : 'drop' })
  })
  return out
}

// ─── پیش‌بینی خطی روند — رگرسیون حداقل مربعات + باند اطمینان ───
// خروجی: پیش‌بینی افق h گام بعدی با باند ۸۰٪ مبتنی بر انحراف معیار باقیمانده‌ها.
// سری با کمتر از ۴ نقطه معتبر → null (پیش‌بینی بی‌معنا).
export type ForecastPoint = { step: number; value: number; lower: number; upper: number }

export function linearForecast(values: number[], horizon = 3): ForecastPoint[] | null {
  const pts = values.filter((v) => Number.isFinite(v))
  const n = pts.length
  if (n < 4 || horizon < 1 || horizon > 12) return null
  // رگرسیون روی اندیس نقاط معتبر — قرارداد: سری پیوسته ماهانه
  const xs = pts.map((_, i) => i)
  const meanX = xs.reduce((a, x) => a + x, 0) / n
  const meanY = pts.reduce((a, y) => a + y, 0) / n
  let sxy = 0
  let sxx = 0
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - meanX) * (pts[i] - meanY)
    sxx += (xs[i] - meanX) * (xs[i] - meanX)
  }
  const slope = sxx > 0 ? sxy / sxx : 0
  const intercept = meanY - slope * meanX
  // انحراف معیار باقیمانده‌ها — عرض باند اطمینان
  let residualSq = 0
  for (let i = 0; i < n; i++) {
    const fitted = intercept + slope * xs[i]
    residualSq += (pts[i] - fitted) * (pts[i] - fitted)
  }
  const std = Math.sqrt(residualSq / n)
  const band = 1.28 * std // ~۸۰٪ باند برای توزیع نرمال
  const out: ForecastPoint[] = []
  for (let h = 1; h <= horizon; h++) {
    const x = n - 1 + h
    const value = Math.max(0, Math.round(intercept + slope * x))
    const lower = Math.max(0, Math.round(value - band))
    const upper = Math.max(value, Math.round(value + band))
    out.push({ step: h, value, lower, upper })
  }
  return out
}

// ─── امتیاز سلامت مشتری — ترکیب وزنی چهار مؤلفه + جریمه ریسک ───
// هر مؤلفه ۰ تا ۱۰۰؛ وزن‌ها: فعالیت اخیر ۳۰٪، تکرار خرید ۲۵٪، ارزش پرداخت ۲۵٪، نظم پرداخت ۲۰٪.
// جریمه ریسک: سهم مطالبات سررسیدگذشته از کل صورتحساب — حداکثر ۴۰ امتیاز.
export type HealthInput = {
  /** روز از آخرین پرداخت — null یعنی هیچ پرداختی ثبت نشده */
  daysSinceLastPaid: number | null
  /** تعداد فاکتورهای پرداخت‌شده ۱۲ ماه اخیر */
  paidCount12: number
  /** جمع پرداخت ۱۲ ماه اخیر (تومان) */
  paidTotal12: number
  /** میانگین روز وصول این مشتری — null یعنی بدون نمونه */
  avgDaysToPay: number | null
  /** میانگین روز وصول سازمان — مبنای مقایسه */
  orgAvgDaysToPay: number | null
  /** مانده باز صادرشده/ارسال‌شده (تومان) */
  openTotal: number
  /** بخش سررسیدگذشته مانده باز (تومان) */
  overdueTotal: number
  /** میانگین ارزش پرداخت مشتریان سازمان (تومان) — مبنای مقایسه */
  orgAvgPaidTotal: number
}

export type HealthGrade = 'excellent' | 'good' | 'watch' | 'critical'

export type HealthScore = {
  score: number
  grade: HealthGrade
  components: { recency: number; frequency: number; volume: number; discipline: number }
  riskPenalty: number
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

export function healthScore(input: HealthInput): HealthScore {
  // فعالیت اخیر — ۹۰ روز بدون پرداخت → صفر؛ پرداخت امروز → صد
  const recency = input.daysSinceLastPaid === null ? 0 : Math.round(clamp01(1 - input.daysSinceLastPaid / 90) * 100)
  // تکرار خرید — ۶ پرداخت در سال → صد
  const frequency = Math.round(clamp01(input.paidCount12 / 6) * 100)
  // ارزش پرداخت — دوبار میانگین سازمان → صد
  const volBase = Math.max(1, input.orgAvgPaidTotal * 2)
  const volume = input.paidTotal12 <= 0 ? 0 : Math.round(clamp01(input.paidTotal12 / volBase) * 100)
  // نظم پرداخت — نسبت میانگین وصول سازمان به وصول مشتری؛ سریع‌تر از میانگین = بهتر
  let discipline: number
  if (input.avgDaysToPay === null || input.avgDaysToPay <= 0) {
    discipline = 50 // بدون نمونه — خنثی
  } else if (input.orgAvgDaysToPay !== null && input.orgAvgDaysToPay > 0) {
    discipline = Math.round(clamp01(input.orgAvgDaysToPay / input.avgDaysToPay) * 100)
  } else {
    // بدون مبنای سازمان — مرجع مطلق ۳۰ روز
    discipline = Math.round(clamp01(30 / input.avgDaysToPay) * 100)
  }
  // جریمه ریسک — سهم سررسیدگذشته از (مانده باز + پرداخت سال)؛ سقف ۴۰
  const billedRiskBase = Math.max(1, input.openTotal + input.paidTotal12)
  const riskPenalty = input.overdueTotal > 0 ? Math.min(40, Math.round((input.overdueTotal / billedRiskBase) * 60)) : 0

  const score = Math.max(
    0,
    Math.min(
      100,
      Math.round(recency * 0.3 + frequency * 0.25 + volume * 0.25 + discipline * 0.2) - riskPenalty,
    ),
  )
  const grade: HealthGrade = score >= 80 ? 'excellent' : score >= 60 ? 'good' : score >= 35 ? 'watch' : 'critical'
  return { score, grade, components: { recency, frequency, volume, discipline }, riskPenalty }
}

// برچسب و رنگ کلاس سلامت — مشترک UI
export const HEALTH_GRADE_FA: Record<HealthGrade, string> = {
  excellent: 'عالی',
  good: 'خوب',
  watch: 'نیازمند توجه',
  critical: 'بحرانی',
}

export const HEALTH_GRADE_ADVICE: Record<HealthGrade, string> = {
  excellent: 'این مشتری در بهترین وضعیت است — رابطه را با پیشنهادهای تازه حفظ کنید.',
  good: 'وضعیت رابطه مطلوب است؛ پیگیری منظم پرداخت‌ها کافی است.',
  watch: 'نشانه‌های افت در رابطه دیده می‌شود — تماس پیگیری و پیشنهاد تسهیل پرداخت توصیه می‌شود.',
  critical: 'ریسک از دست رفتن مشتری بالاست — اقدام فوری فروش و مذاکره تسویه لازم است.',
}

// ─── هشدار هوشمند — قاعده آتش‌گرفتن با دوره خنک‌کاری ───
// پس از هر آتش‌گرفتن، همان قاعده تا ۲۴ ساعت دوباره اعلان نمی‌سازد.
export const ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000

export type AlertRuleLite = { type: string; threshold: number; lastFiredAt: Date | null }

/** آیا قاعده با مقدار فعلی باید اعلان بسازد؟ — محض و تست‌پذیر */
export function shouldFire(rule: AlertRuleLite, value: number, now: Date): boolean {
  if (!Number.isFinite(value) || !Number.isFinite(rule.threshold)) return false
  const crossed = rule.type === 'WALLET_LT' ? value < rule.threshold : value >= rule.threshold
  if (!crossed) return false
  if (rule.lastFiredAt === null) return true
  return now.getTime() - rule.lastFiredAt.getTime() >= ALERT_COOLDOWN_MS
}

// ─── CSV — ساخت خروجی با BOM و گارد تزریق فرمول اکسل (هم‌سو با خروجی فاکتور) ───
// قرارداد مشترک: همه سلول‌ها کوتیشن کامل + خنثی‌سازی شروع با = + - @
export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return ''
  let s = typeof v === 'number' ? String(v) : v
  s = s.replace(/\r?\n/g, ' ').trim()
  if (s === '') return ''
  if (/^[=+\-@]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

export function buildCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const head = headers.map(csvCell).join(',')
  const body = rows.map((r) => r.map(csvCell).join(',')).join('\r\n')
  return '\uFEFF' + (body ? `${head}\r\n${body}` : head)
}
