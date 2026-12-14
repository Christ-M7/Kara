// ─────────────────────────────────────────────────────────────────────────────────
// موتور هوشمند کارا (نسخه ۹.۰) — توابع محض بدون وابستگی خارجی
// هر تابع این فایل باید:
//  ۱) کاملاً قطعی باشد (بدون Date.now / Math.random / fetch) تا در harness تست‌پذیر باشد
//  ۲) هم روی سرور و هم روی کلاینت قابل استفاده باشد (بدون import سرور/کلاینت)
// قرارداد نام‌ها: ورودی و خروجی عدد؛ مبالغ به تومان.
// ─────────────────────────────────────────────────────────────────────────────────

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

// سال شمسی — با همان قرارداد کش روزانه (نسخهٔ ۱۸.۰ برای پروژهٔ پایان سال مالی)
const jYearFmt = (() => {
  try {
    return new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric' })
  } catch {
    return null
  }
})()

const jYearCache = new Map<string, number>()

/** سال شمسی (مثلاً ۱۴۰۴) — تاریخ نامعتبر → ۰ */
export function jalaliYearNum(d: Date): number {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return 0
  const key = d.toISOString().slice(0, 10)
  const cached = jYearCache.get(key)
  if (cached !== undefined) return cached
  if (!jYearFmt) return 0
  try {
    const parts = jYearFmt.formatToParts(d)
    const y = parts.find((p) => p.type === 'year')
    const n = y ? Number(y.value.replace(/[^\d]/g, '')) : 0
    if (n > 0) {
      jYearCache.set(key, n)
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
  // قرارداد پسوند نوع: «_LT» یعنی آتش زیر آستانه، بقیه «_GT» یعنی آتش بالای آستانه
  // نسخهٔ ۱۸.۰: HEALTH_SCORE_LT (نمرهٔ سلامت مالی) به خانوادهٔ آستانهٔ زیرین پیوست
  // نسخهٔ ۲۰.۰: ONTIME_SHARE_LT (نظم پرداخت) و STABILITY_SCORE_LT (پایداری درآمد) —
  // هر دو آستانهٔ زیرین‌اند و باید در همین مجموعه باشند (رفع همان الگوی خطای HEALTH_SCORE_LT v18)
  const ltTypes = new Set(['WALLET_LT', 'EXPECTED_CASH_30D_LT', 'RUNWAY_DAYS_LT', 'HEALTH_SCORE_LT', 'ONTIME_SHARE_LT', 'STABILITY_SCORE_LT'])
  const crossed = ltTypes.has(rule.type) ? value < rule.threshold : value >= rule.threshold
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

// ─────────────────────────────────────────────────────────────────────────────────
// نسخه ۱۰.۰ — «نسل سوم چارت هوشمند»: قیف چرخه فاکتور، همبستگی پراکندگی،
// شبیه‌ساز سناریو، اسکنر سلامت داده و گیج هدف ماهانه.
// همه توابع این بخش قطعی و بدون وابستگی خارجی‌اند (قرارداد همان فایل).
// ─────────────────────────────────────────────────────────────────────────────────

// ─── قیف چرخه فاکتور — از پیش‌نویس تا پرداخت با نرخ عبور هر مرحله ───
export type FunnelStage = {
  key: string
  label: string
  count: number
  total: number
  /** درصد نسبت به مرحله نخست (پیش‌نویس) */
  pctOfFirst: number | null
  /** درصد عبور از مرحله قبل */
  pctOfPrev: number | null
}

/** ترتیب ثابت مراحل قیف — برچسب از INVOICE_STATUS کلاینت می‌آید؛ اینجا برچسب مستقل */
export const FUNNEL_STAGE_ORDER = ['DRAFT', 'ISSUED', 'SENT', 'PAID'] as const
export const FUNNEL_STAGE_LABELS: Record<(typeof FUNNEL_STAGE_ORDER)[number], string> = {
  DRAFT: 'پیش‌نویس',
  ISSUED: 'صادرشده',
  SENT: 'ارسال‌شده',
  PAID: 'پرداخت‌شده',
}

/**
 * ساخت مراحل قیف از شمارش/جمع وضعیت‌ها.
 * ورودی: map وضعیت → { count, total } (کل تاریخ سازمان).
 * خروجی: مراحل به ترتیب چرخه؛ CANCELED/QUOTE خارج از قیف‌اند و جداگانه روایت می‌شوند.
 */
export function buildFunnel(
  counts: Record<string, number>,
  totals: Record<string, number>,
): FunnelStage[] {
  const stages: FunnelStage[] = []
  let prevCount: number | null = null
  let firstCount: number | null = null
  for (const key of FUNNEL_STAGE_ORDER) {
    const count = Math.max(0, Math.round(Number(counts[key] ?? 0)))
    const total = Math.max(0, Number(totals[key] ?? 0))
    if (firstCount === null) firstCount = count
    stages.push({
      key,
      label: FUNNEL_STAGE_LABELS[key],
      count,
      total,
      pctOfFirst: firstCount > 0 ? Math.round((count / firstCount) * 100) : null,
      pctOfPrev: prevCount !== null && prevCount > 0 ? Math.round((count / prevCount) * 100) : null,
    })
    prevCount = count
  }
  return stages
}

/** روایت قطعی فارسی قیف — گلوگاه چرخه + ابطال‌ها */
export function funnelNarrative(stages: FunnelStage[], canceledCount: number): string {
  const sent = stages.find((s) => s.key === 'SENT')
  const paid = stages.find((s) => s.key === 'PAID')
  if (!sent || !paid) return 'داده کافی برای تحلیل قیف چرخه فاکتور وجود ندارد.'
  if (sent.count === 0) {
    return 'هنوز فاکتوری به مرحله ارسال نرسیده است — با صدور و ارسال نخستین فاکتور، تحلیل گلوگاه چرخه فعال می‌شود.'
  }
  const conv = sent.count > 0 ? Math.round((paid.count / sent.count) * 100) : 0
  const weakest = stages
    .filter((s) => s.pctOfPrev !== null && s.count > 0)
    .sort((a, b) => (a.pctOfPrev ?? 100) - (b.pctOfPrev ?? 100))[0]
  const cancelPart = canceledCount > 0 ? ` و ${canceledCount.toLocaleString('fa-IR')} فاکتور ابطال‌شده خارج از قیف` : ''
  return `عبور از ارسال به پرداخت: ${conv.toLocaleString('fa-IR')}٪ — باریک‌ترین گذر چرخه «${weakest?.label ?? '—'}» است${cancelPart}.`
}

// ─── همبستگی پیرسون — مبلغ فاکتور × روز وصول ───
/** r در بازه −۱..۱؛ کمتر از ۵ نمونه یا واریانس صفر → null */
export function pearson(pairs: { x: number; y: number }[]): number | null {
  const pts = pairs.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
  const n = pts.length
  if (n < 5) return null
  const meanX = pts.reduce((a, p) => a + p.x, 0) / n
  const meanY = pts.reduce((a, p) => a + p.y, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (const p of pts) {
    const dx = p.x - meanX
    const dy = p.y - meanY
    sxy += dx * dy
    sxx += dx * dx
    syy += dy * dy
  }
  if (sxx <= 0 || syy <= 0) return null
  const r = sxy / Math.sqrt(sxx * syy)
  if (!Number.isFinite(r)) return null
  return Math.round(r * 100) / 100
}

/** روایت قطعی همبستگی مبلغ × روز وصول */
export function scatterNarrative(r: number | null, samples: number): string {
  if (r === null) {
    return samples > 0
      ? `تعداد نمونه‌های وصول (${samples.toLocaleString('fa-IR')} مورد) برای تحلیل همبستگی کافی نیست — با پرداخت‌های بیشتر، الگوی «مبلغ × سرعت وصول» کشف می‌شود.`
      : 'هنوز پرداختی ثبت نشده است — پس از نخستین پرداخت، تحلیل پراکندگی فعال می‌شود.'
  }
  const abs = Math.abs(r)
  const strength = abs >= 0.6 ? 'قوی' : abs >= 0.3 ? 'متوسط' : 'ضعیف'
  const dir = r > 0 ? 'مثبت' : 'منفی'
  const meaning =
    r > 0.3
      ? 'فاکتورهای بزرگ‌تر دیرتر وصول می‌شوند — برای آن‌ها پیگیری زودهنگام بچینید.'
      : r < -0.3
        ? 'فاکتورهای بزرگ‌تر سریع‌تر وصول می‌شوند — مشتریان ارزشمند منظم‌اند.'
        : 'اندازه فاکتور بر سرعت وصول بی‌اثر است — عامل اصلی، فرآیند پیگیری است.'
  return `همبستگی ${dir} ${strength} (r=${r.toLocaleString('fa-IR')}) — ${meaning}`
}

// ─── شبیه‌ساز سناریو — چه می‌شود اگر قیمت/وصول/مشتری تغییر کند؟ ───
export type ScenarioParams = {
  /** تغییر درصدی قیمت/میانگین فاکتور — −۵۰ تا +۱۰۰ */
  priceDeltaPct: number
  /** بهبود درصدی نرخ وصول — −۵۰ تا +۵۰ */
  collectionDeltaPct: number
  /** رشد ماهانه مشتری/تعداد فاکتور — −۳۰ تا +۵۰ */
  customerGrowthPct: number
}

export type ScenarioPoint = {
  step: number
  /** سناریوی پایه — بدون تغییر (تکرار میانگین جاری) */
  base: number
  /** سناریوی شبیه‌سازی‌شده */
  simulated: number
  /** کران بالا/پایین قطعی — ±۱۵٪ اثر ترکیبی */
  upper: number
  lower: number
}

export type ScenarioResult = {
  points: ScenarioPoint[]
  baseTotal: number
  simulatedTotal: number
  deltaPct: number
  narrative: string[]
}

const clampPct = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0))

/**
 * پیش‌بینی قطعی ۶ ماه آینده از میانگین پرداخت ماهانه جاری.
 * مولفه‌ها ضربی‌اند: میانگین × (۱ + رشد مشتری)^t × (۱ + قیمت) × ضریب وصول.
 * نرخ وصول پایه: نسبت پرداخت به صادرشده ماه آخر (اگر موجود) وگرنه ۱.
 */
export function simulateScenario(
  monthlyPaid: number[],
  params: ScenarioParams,
  horizon = 6,
): ScenarioResult | null {
  const series = monthlyPaid.map((v) => (Number.isFinite(v) && v >= 0 ? v : 0)).filter((v) => v > 0)
  if (series.length < 3 || horizon < 1 || horizon > 12) return null
  const window = series.slice(-6)
  const avg = window.reduce((a, v) => a + v, 0) / window.length
  const price = 1 + clampPct(params.priceDeltaPct, -50, 100) / 100
  const growth = 1 + clampPct(params.customerGrowthPct, -30, 50) / 100
  const collection = 1 + clampPct(params.collectionDeltaPct, -50, 50) / 100
  const points: ScenarioPoint[] = []
  for (let t = 1; t <= horizon; t++) {
    const base = Math.round(avg)
    const sim = Math.max(0, Math.round(avg * Math.pow(growth, t) * price * collection))
    const band = Math.max(0, Math.round(Math.abs(sim - base) * 0.15))
    points.push({ step: t, base, simulated: sim, upper: sim + band, lower: Math.max(0, sim - band) })
  }
  const baseTotal = points.reduce((a, p) => a + p.base, 0)
  const simulatedTotal = points.reduce((a, p) => a + p.simulated, 0)
  const deltaPct = baseTotal > 0 ? Math.round(((simulatedTotal - baseTotal) / baseTotal) * 100) : 0
  const fa = (n: number) => Math.round(n).toLocaleString('fa-IR')
  const narrative: string[] = []
  narrative.push(
    deltaPct >= 0
      ? `اثر ترکیبی سناریو در ۶ ماه: ${fa(deltaPct)}٪ رشد — درآمد شبیه‌سازی‌شده ${fa(simulatedTotal)} در برابر ${fa(baseTotal)} تومان پایه.`
      : `اثر ترکیبی سناریو در ۶ ماه: ${fa(Math.abs(deltaPct))}٪ افت — احتیاط: این ترکیب درآمد را کاهش می‌دهد.`,
  )
  if (params.customerGrowthPct > 0 && Math.pow(1 + clampPct(params.customerGrowthPct, -30, 50) / 100, horizon) > 2) {
    narrative.push('رشد ماهانه انتخابی طی ۶ ماه بیش از دوبرابر می‌شود — مطمئن شوید ظرفیت عملیاتی و سقف پلن تاب می‌آورد.')
  }
  if (params.collectionDeltaPct < 0) {
    narrative.push('کاهش نرخ وصول مستقیماً جریان نقد را می‌بُرد — پیگیری سررسیدها را هم‌زمان تقویت کنید.')
  }
  if (deltaPct === 0) {
    narrative.push('ترکیب فعلی عملاً بی‌اثر است — حداقل یکی از سه اهرم را تغییر دهید تا اثر دیده شود.')
  }
  return { points, baseTotal, simulatedTotal, deltaPct, narrative }
}

// ─── اسکنر سلامت داده — کشف زودهنگام مسائل کیفیت ───
export type QualityFinding = {
  code: string
  severity: 'high' | 'medium' | 'low'
  title: string
  detail: string
  count: number
}

export type QualityInput = {
  customers: { id: string; name: string; phone: string | null; email: string | null }[]
  /** فاکتورهای پیش‌نویس قدیمی — بیش از ۳۰ روز از ساخت */
  oldDraftCount: number
  /** فاکتورهای صادر/ارسال‌شده بدون تاریخ سررسید */
  missingDueDateCount: number
  /** فاکتورهای سررسیدگذشته باز */
  overdueCount: number
  /** جمع هزینه‌ها و سهم دسته «سایر» */
  expenseTotal: number
  expenseOther: number
  /** چک برگشتی */
  chequesBounced: number
}

export type QualityReport = {
  /** ۰ تا ۱۰۰ — هرچه بالاتر، داده پاکیزه‌تر */
  score: number
  findings: QualityFinding[]
  passed: number
  totalChecks: number
  narrative: string
}

/** نرمال‌سازی سبک نام برای کشف تکراری‌ها — فاصله/نیم‌فاصله/ی‌ک عربی */
function normName(s: string): string {
  return s
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * شش بررسی قطعی روی عکس داده سازمان؛ هر یافته با شدت و شرح فارسی.
 * امتیاز از ۱۰۰ شروع و با وزن شدت کم می‌شود: high −۱۵، medium −۸، low −۳.
 */
export function dataQualityScan(input: QualityInput): QualityReport {
  const findings: QualityFinding[] = []

  // ۱) مشتری تکراری بر اساس نام نرمال‌شده
  const nameCount = new Map<string, number>()
  for (const c of input.customers) {
    const key = normName(c.name)
    if (key) nameCount.set(key, (nameCount.get(key) ?? 0) + 1)
  }
  const dupNames = [...nameCount.values()].filter((n) => n > 1).length
  if (dupNames > 0) {
    findings.push({
      code: 'DUP_CUSTOMER',
      severity: 'medium',
      title: 'مشتری با نام مشابه تکراری',
      detail: `${dupNames.toLocaleString('fa-IR')} نام مشتری بیش از یک‌بار ثبت شده — رکوردها را ادغام کنید تا گزارش‌ها دوبرابر شمرده نشوند.`,
      count: dupNames,
    })
  }

  // ۲) مشتری بدون شماره تماس
  const noPhone = input.customers.filter((c) => !c.phone || c.phone.trim() === '').length
  if (noPhone > 0) {
    findings.push({
      code: 'NO_PHONE',
      severity: 'low',
      title: 'مشتری بدون شماره تماس',
      detail: `${noPhone.toLocaleString('fa-IR')} مشتری شماره تماس ندارند — یادآوری پیامکی و لینک پرداخت برای آن‌ها ممکن نیست.`,
      count: noPhone,
    })
  }

  // ۳) پیش‌نویس قدیمی
  if (input.oldDraftCount > 0) {
    findings.push({
      code: 'OLD_DRAFT',
      severity: 'low',
      title: 'پیش‌نویس متروکه',
      detail: `${input.oldDraftCount.toLocaleString('fa-IR')} پیش‌نویس بیش از ۳۰ روز بی‌تحریک مانده — یا صادر کنید یا ابطال.`,
      count: input.oldDraftCount,
    })
  }

  // ۴) فاکتور بدون سررسید
  if (input.missingDueDateCount > 0) {
    findings.push({
      code: 'NO_DUE_DATE',
      severity: 'medium',
      title: 'فاکتور بدون تاریخ سررسید',
      detail: `${input.missingDueDateCount.toLocaleString('fa-IR')} فاکتور صادر/ارسال‌شده سررسید ندارند — بدون سررسید، سنی مطالبات و هشدارها کور می‌شوند.`,
      count: input.missingDueDateCount,
    })
  }

  // ۵) سررسیدگذشته باز
  if (input.overdueCount > 0) {
    findings.push({
      code: 'OVERDUE_OPEN',
      severity: 'high',
      title: 'مطالبات سررسیدگذشته',
      detail: `${input.overdueCount.toLocaleString('fa-IR')} فاکتور از سررسید گذشته و هنوز باز است — اولویت اول وصول امروز.`,
      count: input.overdueCount,
    })
  }

  // ۶) تمرکز دسته «سایر» در هزینه‌ها
  const otherPct = input.expenseTotal > 0 ? Math.round((input.expenseOther / input.expenseTotal) * 100) : 0
  if (otherPct > 40) {
    findings.push({
      code: 'OTHER_HEAVY',
      severity: 'low',
      title: 'هزینه‌های بی‌دسته',
      detail: `${otherPct.toLocaleString('fa-IR')}٪ هزینه‌ها در دسته «سایر» است — دسته‌بندی دقیق، تحلیل سود و زیان را معنادار می‌کند.`,
      count: input.expenseOther,
    })
  }

  // ۷) چک برگشتی
  if (input.chequesBounced > 0) {
    findings.push({
      code: 'BOUNCED_CHEQUE',
      severity: 'high',
      title: 'چک برگشتی در سابقه',
      detail: `${input.chequesBounced.toLocaleString('fa-IR')} چک برگشتی ثبت شده — وضعیت نقدینگی طرف حساب را پیش از چک بعدی بسنجید.`,
      count: input.chequesBounced,
    })
  }

  const weight = { high: 15, medium: 8, low: 3 } as const
  const deductions = findings.reduce((a, f) => a + weight[f.severity], 0)
  const score = Math.max(0, Math.min(100, 100 - deductions))
  const grade =
    score >= 90
      ? 'داده‌های سازمان پاکیزه و قابل‌اتکاست — گزارش‌های هوشمند با بالاترین دقت کار می‌کنند.'
      : score >= 70
        ? 'وضعیت داده خوب است اما چند مورد قابل اصلاح دارید — یافته‌های فهرست را مرور کنید.'
        : score >= 40
          ? 'کیفیت داده متوسط است — چند یافته مهم روی دقت گزارش‌ها اثر گذاشته‌اند.'
          : 'داده نیازمند رسیدگی جدی است — یافته‌های پررنگ را اول اصلاح کنید.'
  return {
    score,
    findings,
    passed: 7 - findings.length,
    totalChecks: 7,
    narrative: `امتیاز سلامت داده: ${score.toLocaleString('fa-IR')} از ۱۰۰ — ${grade}`,
  }
}

// ─── گیج هدف ماهانه — درصد تحقق با وضعیت قطعی ───
export function goalGauge(
  current: number,
  target: number | null,
): { pct: number; state: 'none' | 'progress' | 'achieved'; label: string } {
  const cur = Math.max(0, Number.isFinite(current) ? current : 0)
  if (target === null || !Number.isFinite(target) || target <= 0) {
    return { pct: 0, state: 'none', label: 'هدف تنظیم نشده' }
  }
  const pct = Math.min(100, Math.round((cur / target) * 100))
  return {
    pct,
    state: pct >= 100 ? 'achieved' : 'progress',
    label: pct >= 100 ? 'هدف ماه محقق شد' : 'در مسیر هدف',
  }
}
