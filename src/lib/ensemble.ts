import { jalaliMonthNum } from '@/lib/smart'

/*
  موتور پیش‌بینی اجتماع کارا (نسخه ۱۲.۰) — کاملاً قطعی و بدون شبکه
  سه مدل ساده روی سری پرداخت ماهانه:
    ۱) linear    — رگرسیون حداقل مربعات روی اندیس ماه‌ها
    ۲) ses       — هموارسازی نمایی ساده با آلفای بهینه‌شده روی آزمون پیوسته
    ۳) seasonal  — ساده‌وار فصلی: میانگین همان ماه شمسی در تاریخچه
  اعتبارسنجی: آزمون پیوسته walk-forward روی ۳ نقطه انتهایی — خطای هر مدل
  به‌صورت MAPE (میانگین درصد خطای مطلق) محاسبه و وزن هر مدل متناسب با وارون
  خطای آن در ترکیب نهایی است. باند عدم‌قطعیت از MAPE وزنی ساخته می‌شود.
  خروجی کاملاً تکرارپذیر است — هیچ مدل زبانی در محاسبه اعداد دخالت ندارد.
*/

export type EnsembleModelKey = 'linear' | 'ses' | 'seasonal'

export type EnsembleModelPoint = { step: number; value: number }

export type EnsembleModel = {
  key: EnsembleModelKey
  label: string
  /** میانگین درصد خطای مطلق آزمون پیوسته — null یعنی نمونه کافی نیست */
  mape: number | null
  points: EnsembleModelPoint[]
}

export type EnsembleBlendPoint = { step: number; value: number; lower: number; upper: number }

export type EnsembleWeights = { linear: number; ses: number; seasonal: number }

export type EnsembleResult = {
  models: EnsembleModel[]
  blend: EnsembleBlendPoint[]
  weights: EnsembleWeights
  bestModel: EnsembleModelKey | null
  mapeBlend: number | null
  narrative: string[]
}

const MODEL_LABELS: Record<EnsembleModelKey, string> = {
  linear: 'رگرسیون خطی',
  ses: 'هموارسازی نمایی',
  seasonal: 'الگوی فصلی',
}

const fa = (v: number) => v.toLocaleString('fa-IR')

// رگرسیون حداقل مربعات — بازگشت شیب و عرض از مبدأ
function fitLinear(values: number[]): { slope: number; intercept: number } | null {
  const n = values.length
  if (n < 3) return null
  const meanX = (n - 1) / 2
  const meanY = values.reduce((a, y) => a + y, 0) / n
  let sxy = 0
  let sxx = 0
  for (let i = 0; i < n; i++) {
    sxy += (i - meanX) * (values[i] - meanY)
    sxx += (i - meanX) * (i - meanX)
  }
  const slope = sxx > 0 ? sxy / sxx : 0
  return { slope, intercept: meanY - slope * meanX }
}

function linearPredict(values: number[], horizon: number): EnsembleModelPoint[] | null {
  const fit = fitLinear(values)
  if (!fit) return null
  const n = values.length
  const out: EnsembleModelPoint[] = []
  for (let h = 1; h <= horizon; h++) {
    out.push({ step: h, value: Math.max(0, Math.round(fit.intercept + fit.slope * (n - 1 + h))) })
  }
  return out
}

// هموارسازی نمایی ساده — سطح جاری = α×مشاهده + (۱−α)×سطح قبلی؛ پیش‌بینی = سطح ثابت
function sesLevel(values: number[], alpha: number): number {
  let level = values[0]
  for (let i = 1; i < values.length; i++) level = alpha * values[i] + (1 - alpha) * level
  return level
}

function sesPredict(values: number[], alpha: number, horizon: number): EnsembleModelPoint[] | null {
  if (values.length < 2) return null
  const level = sesLevel(values, alpha)
  const out: EnsembleModelPoint[] = []
  for (let h = 1; h <= horizon; h++) out.push({ step: h, value: Math.max(0, Math.round(level)) })
  return out
}

// بهینه‌سازی آلفا روی شبکه ۰.۱ تا ۰.۹ — کمینه‌سازی خطای آزمون پیوسته
function sesBestAlpha(series: number[], folds: { train: number[]; actual: number }[]): number {
  let bestAlpha = 0.5
  let bestErr = Number.POSITIVE_INFINITY
  for (let a = 1; a <= 9; a++) {
    const alpha = a / 10
    let err = 0
    let count = 0
    for (const f of folds) {
      if (f.train.length < 2) continue
      const pred = sesLevel(f.train, alpha)
      err += (pred - f.actual) * (pred - f.actual)
      count += 1
    }
    if (count > 0 && err < bestErr) {
      bestErr = err
      bestAlpha = alpha
    }
  }
  return bestAlpha
}

// پیش‌بینی ساده‌وار فصلی — میانگین همان ماه شمسی در تمرین؛ فاقد نمونه → میانگین کل
function seasonalPredict(train: number[], trainMonths: number[], targetMonth: number, horizon: number): EnsembleModelPoint[] | null {
  if (train.length < 3) return null
  const sameMonth = train.filter((_, i) => trainMonths[i] === targetMonth)
  const base = sameMonth.length > 0 ? sameMonth.reduce((a, x) => a + x, 0) / sameMonth.length : train.reduce((a, x) => a + x, 0) / train.length
  const out: EnsembleModelPoint[] = []
  for (let h = 1; h <= horizon; h++) out.push({ step: h, value: Math.max(0, Math.round(base)) })
  return out
}

// آزمون پیوسته walk-forward — k گام انتهایی به‌عنوان آزمون، باقی تمرین
function walkForwardMape(
  series: number[],
  months: number[],
  predict: (train: number[], trainMonths: number[]) => EnsembleModelPoint[] | null,
  minTrain: number,
  foldsCount: number,
): number | null {
  const n = series.length
  const errs: number[] = []
  for (let k = foldsCount; k >= 1; k--) {
    const cut = n - k
    if (cut < minTrain) continue
    const train = series.slice(0, cut)
    const trainMonths = months.slice(0, cut)
    const preds = predict(train, trainMonths)
    if (!preds || preds.length === 0) continue
    const actual = series[cut]
    if (!(actual > 0)) continue
    errs.push((Math.abs(preds[0].value - actual) / actual) * 100)
  }
  if (errs.length === 0) return null
  return Math.round((errs.reduce((a, x) => a + x, 0) / errs.length) * 10) / 10
}

// ─── موتور اصلی: ساخت پیش‌بینی اجتماع از سری پرداخت ماهانه ───
export function buildEnsemble(series: number[], months: number[], horizon = 3): EnsembleResult | null {
  const n = series.length
  if (n < 6 || horizon < 1 || horizon > 6) return null
  if (!series.every((v) => Number.isFinite(v))) return null
  if (months.length !== n || !months.every((m) => m >= 1 && m <= 12)) return null

  // شکاف‌های آزمون پیوسته — سه نقطه انتهایی
  const folds: { train: number[]; actual: number; cut: number }[] = []
  for (let k = 3; k >= 1; k--) {
    const cut = n - k
    if (cut < 3) continue
    folds.push({ train: series.slice(0, cut), actual: series[cut], cut })
  }

  // ۱) رگرسیون خطی — آزمون فقط با حداقل ۴ نقطه تمرین
  const linearMape = walkForwardMape(
    series,
    months,
    (train) => {
      const fit = fitLinear(train)
      if (!fit) return null
      return [{ step: 1, value: Math.max(0, Math.round(fit.intercept + fit.slope * train.length)) }]
    },
    4,
    3,
  )
  const linearPts = linearPredict(series, horizon)

  // ۲) هموارسازی نمایی — آلفای بهینه روی شکاف‌های معتبر
  const sesFolds = folds.filter((f) => f.train.length >= 2).map((f) => ({ train: f.train, actual: f.actual }))
  const alpha = sesBestAlpha(series, sesFolds)
  const sesMape = walkForwardMape(
    series,
    months,
    (train) => {
      const a = sesBestAlpha(series, folds.filter((g) => g.train.length >= 2 && g.cut <= train.length).map((g) => ({ train: g.train, actual: g.actual })))
      const level = sesLevel(train, a)
      return [{ step: 1, value: Math.max(0, Math.round(level)) }]
    },
    3,
    3,
  )
  const sesPts = sesPredict(series, alpha, horizon)

  // ۳) الگوی فصلی — ماه شمسی هدف با چرخش ۱۲ ماهه
  const lastMonth = months[n - 1]
  const targetMonths: number[] = []
  for (let h = 1; h <= horizon; h++) targetMonths.push(((lastMonth - 1 + h) % 12) + 1)
  const seasonalMape = walkForwardMape(
    series,
    months,
    (train, trainMonths) => {
      const target = trainMonths.length > 0 ? (trainMonths[trainMonths.length - 1] % 12) + 1 : 1
      const sameMonth = train.filter((_, i) => trainMonths[i] === target)
      const base = sameMonth.length > 0 ? sameMonth.reduce((a, x) => a + x, 0) / sameMonth.length : train.reduce((a, x) => a + x, 0) / train.length
      return [{ step: 1, value: Math.max(0, Math.round(base)) }]
    },
    3,
    3,
  )
  const seasonalPts = targetMonths.map((tm, idx) => {
    const sameMonth = series.filter((_, i) => months[i] === tm)
    const base = sameMonth.length > 0 ? sameMonth.reduce((a, x) => a + x, 0) / sameMonth.length : series.reduce((a, x) => a + x, 0) / n
    return { step: idx + 1, value: Math.max(0, Math.round(base)) }
  })

  const models: EnsembleModel[] = ([
    { key: 'linear', label: MODEL_LABELS.linear, mape: linearMape, points: linearPts ?? [] },
    { key: 'ses', label: MODEL_LABELS.ses, mape: sesMape, points: sesPts ?? [] },
    { key: 'seasonal', label: MODEL_LABELS.seasonal, mape: seasonalMape, points: seasonalPts },
  ] as EnsembleModel[]).filter((m) => m.points.length > 0)

  // وزن‌ها متناسب با وارون خطا — مدل بدون آزمون کنار می‌رود
  const rawWeights: Record<EnsembleModelKey, number | null> = {
    linear: linearMape !== null ? 1 / (linearMape + 5) : null,
    ses: sesMape !== null ? 1 / (sesMape + 5) : null,
    seasonal: seasonalMape !== null ? 1 / (seasonalMape + 5) : null,
  }
  const rawSum = (Object.values(rawWeights).filter((w) => w !== null) as number[]).reduce((a, x) => a + x, 0)
  if (rawSum <= 0) return null
  const weights: EnsembleWeights = {
    linear: rawWeights.linear === null ? 0 : Math.round((rawWeights.linear / rawSum) * 1000) / 1000,
    ses: rawWeights.ses === null ? 0 : Math.round((rawWeights.ses / rawSum) * 1000) / 1000,
    seasonal: rawWeights.seasonal === null ? 0 : Math.round((rawWeights.seasonal / rawSum) * 1000) / 1000,
  }

  // ترکیب وزنی (وزن خام برای دقت حسابی) + باند عدم‌قطعیت بر پایه MAPE وزنی
  const mapeBlend =
    Math.round(
      models.reduce((acc, m) => {
        const w = rawWeights[m.key]
        return m.mape !== null && w !== null ? acc + w * m.mape : acc
      }, 0) * 10,
    ) / 10
  const uncertainty = Math.max(0.12, 0.1 + (mapeBlend / 100) * 1.5)

  const blend: EnsembleBlendPoint[] = []
  for (let h = 1; h <= horizon; h++) {
    const value = Math.max(0, Math.round(models.reduce((acc, m) => {
      const w = rawWeights[m.key]
      return acc + (w ?? 0) * (m.points[h - 1]?.value ?? 0)
    }, 0)))
    blend.push({
      step: h,
      value,
      lower: Math.max(0, Math.round(value * (1 - uncertainty))),
      upper: Math.round(value * (1 + uncertainty)),
    })
  }

  // بهترین مدل — کمترین خطای آزمون معتبر
  const ranked = models.filter((m) => m.mape !== null).sort((a, b) => (a.mape ?? Infinity) - (b.mape ?? Infinity))
  const bestModel = ranked.length > 0 ? ranked[0].key : null

  // روایت قطعی فارسی
  const narrative: string[] = []
  if (bestModel) {
    const best = ranked[0]
    narrative.push(`دقیق‌ترین مدل در آزمون پیوسته: ${best.label} با خطای میانگین ${fa(best.mape ?? 0)}٪ — وزن ترکیب ${fa(Math.round(weights[best.key] * 100))}٪`)
  }
  const dirUp = blend[blend.length - 1].value >= blend[0].value
  narrative.push(
    `روند ترکیبی ${fa(horizon)} ماه آینده ${dirUp ? 'صعودی' : 'نزولی'} است — از ${fa(blend[0].value)} به ${fa(blend[blend.length - 1].value)} تومان در ماه`,
  )
  narrative.push(
    mapeBlend <= 25
      ? 'باند اطمینان فشرده است — مدل‌ها هم‌راستا پیش‌بینی می‌کنند و اتکا به آن منطقی است'
      : 'پراکندگی مدل‌ها بالاست — تصمیم‌ها را با سناریوهای بدبینانه/خوش‌بینانه ترکیب کنید',
  )

  return { models, blend, weights, bestModel, mapeBlend, narrative }
}
