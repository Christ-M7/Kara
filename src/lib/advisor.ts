import type {
  ChartFunnel,
  ChartMonthPoint,
  ChartSignal,
  ChartsKpis,
  ChartAging,
  ChartWaterfall,
} from '@/lib/types'
import { EXPENSE_CATEGORY } from '@/lib/labels'

/*
  اتاق تصمیم کارا (نسخه ۱۱.۰) — موتور محض توصیه‌های اقدام‌پذیر
  همه توابع این ماژول قطعی و بدون شبکه‌اند؛ ورودی از موتور داده نمودارها می‌آید و
  خروجی فهرست اولویت‌بندی‌شده اقدام‌ها با نمره ۰..۱۰۰، لحن و پیوند ناوبری است.
  طراحی مشابه simulateScenario/dataQualityScan موتور هوشمند — قابل تست در هارنس.
  افزوده‌های این فایل (نسخه ۱۱.۰):
    ۱) buildAdvisor        — موتور اتاق تصمیم (۲۰ قاعده قطعی با نمره‌گذاری)
    ۲) goalEta             — تخمین زمان تحقق هدف ماه بر پایه سرعت جاری
    ۳) buildSankeyFlow     — گراف جریان پول (درآمد → دسته‌های هزینه → سود)
    ۴) customerQuadrantSplit — ماتریس ارزش مشتری با چهار ربع (ستون/قهرمان/ظهور/خفته)
    ۵) activityMonthGrid   — شبکه ماهانه فعالیت (هفته شمسی از شنبه) برای نقشه حرارتی روزها
*/

// ─── ورودی اتاق تصمیم ───
export type AdvisorInput = {
  kpis: Pick<
    ChartsKpis,
    'unpaidTotal' | 'unpaidCount' | 'overdueTotal' | 'overdueCount' | 'avgDaysToPay' | 'collectionRatePct' | 'paidDeltaPct' | 'walletBalance' | 'paid30d'
  >
  aging: ChartAging
  funnel: ChartFunnel
  signals: ChartSignal[]
  monthly12: ChartMonthPoint[]
  waterfall: ChartWaterfall
  /** امتیاز سلامت داده از /api/reports/quality — null یعنی هنوز بارگیری نشده */
  qualityScore: number | null
  /** هدف ماهانه از انبار محلی — null یعنی تنظیم نشده */
  goal: number | null
  /** درصد سپری‌شده ماه جاری ۰..۱۰۰ */
  monthElapsedPct: number
}

export type AdvisorTone = 'critical' | 'warning' | 'positive' | 'info'

export type AdvisorAction = {
  id: string
  title: string
  detail: string
  /** نمره اولویت ۰..۱۰۰ — بزرگ‌تر = فوری‌تر */
  score: number
  tone: AdvisorTone
  /** برچسب دکمه اقدام */
  cta: string
  /** کلید نما برای ناوبری داشبورد */
  view: string
}

const fa = (v: number) => v.toLocaleString('fa-IR')
const faC = (v: number) =>
  new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

// کمکی: میانگین پنجره‌ای ساده
function mean(xs: number[]): number {
  return xs.length > 0 ? xs.reduce((a, x) => a + x, 0) / xs.length : 0
}

// ─── ۱) موتور اتاق تصمیم — قواعد قطعی با نمره اولویت ───
// هر قاعده یک اقدام می‌سازد؛ خروجی نهایی مرتب بر نمره نزولی و حداکثر ۶ کارت.
export function buildAdvisor(input: AdvisorInput): AdvisorAction[] {
  const out: AdvisorAction[] = []
  const { kpis, aging, funnel, signals, monthly12, waterfall, qualityScore, goal, monthElapsedPct } = input

  // ۱-۱) معوق‌های سررسید گذشته — فوری‌ترین اقدام همیشه (یادآوری گروهی)
  if (kpis.overdueCount > 0) {
    const score = Math.min(98, 72 + kpis.overdueCount)
    out.push({
      id: 'overdue_chase',
      title: `${fa(kpis.overdueCount)} فاکتور سررسید گذشته`,
      detail: `${faC(kpis.overdueTotal)} تومان معوق — ارسال یادآوری گروهی میانگین وصول را به‌طور مستقیم بالا می‌برد.`,
      score,
      tone: 'critical',
      cta: 'یادآوری گروهی',
      view: 'invoices',
    })
  }

  // ۱-۲) سود ۱۲ ماه منفی — آژیر قرمز اقتصاد واحد
  if (waterfall.revenue > 0 && waterfall.expenses > 0 && waterfall.profit < 0) {
    out.push({
      id: 'profit_negative',
      title: 'سود ۱۲ ماه اخیر منفی است',
      detail: `هزینه‌ها (${faC(waterfall.expenses)}) از درآمد (${faC(waterfall.revenue)}) جلوتر رفته‌اند — اولویت با کاهش هزینه یا تسریع وصول.`,
      score: 96,
      tone: 'critical',
      cta: 'سود و زیان',
      view: 'reports',
    })
  }

  // ۱-۳) مطالبات خطرناک — سبد ۶۱ روز به بالا
  const dangerousAging = aging.totals.d61_90 + aging.totals.d90plus
  if (dangerousAging > 0 && aging.grandTotal > 0) {
    const share = Math.round((dangerousAging / aging.grandTotal) * 100)
    out.push({
      id: 'aging_danger',
      title: `${fa(share)}٪ مطالبات در خطر کهنگی`,
      detail: `${faC(dangerousAging)} تومان بیش از ۶۰ روز معوق است — تعقیب تلفنی این سبد، ریسک سوخت مطلوب را کم می‌کند.`,
      score: Math.min(92, 58 + share),
      tone: 'warning',
      cta: 'سنی مطالبات',
      view: 'reports',
    })
  }

  // ۱-۴) نرخ وصول پایین ۱۲ ماهه
  if (kpis.collectionRatePct !== null && kpis.collectionRatePct < 70) {
    out.push({
      id: 'collection_low',
      title: 'نرخ وصول ۱۲ ماه زیر ۷۰٪',
      detail: `نرخ جاری ${fa(kpis.collectionRatePct)}٪ است — لینک پرداخت عمومی روی فاکتورها تاخیر تسویه را کوتاه می‌کند.`,
      score: 74,
      tone: 'warning',
      cta: 'فاکتورها',
      view: 'invoices',
    })
  }

  // ۱-۵) حاشیه سود نازک اما مثبت
  if (waterfall.profit > 0 && waterfall.marginPct !== null && waterfall.marginPct < 10) {
    out.push({
      id: 'margin_thin',
      title: 'حاشیه سود نازک‌تر از ۱۰٪',
      detail: `حاشیه فعلی ${fa(waterfall.marginPct)}٪ است — بزرگ‌ترین دسته هزینه را بازبینی یا قیمت‌گذاری را بازنگری کنید.`,
      score: 68,
      tone: 'warning',
      cta: 'آبشاری سود',
      view: 'dashboard',
    })
  }

  // ۱-۶) کندی وصول — میانگین روز پرداخت
  if (kpis.avgDaysToPay !== null && kpis.avgDaysToPay > 45) {
    out.push({
      id: 'slow_pay',
      title: 'میانگین وصول کند است',
      detail: `فاکتورها به‌طور میانگین ${fa(kpis.avgDaysToPay)} روزه بسته می‌شوند — پیش‌پرداخت یا تخفیف تسویه زودهنگام را امتحان کنید.`,
      score: 60,
      tone: 'warning',
      cta: 'پراکندگی وصول',
      view: 'dashboard',
    })
  }

  // ۱-۷) پیش‌نویس‌های انباشته — قیف چرخه
  const draftStage = funnel.stages.find((s) => s.key === 'DRAFT')
  if (draftStage && draftStage.count >= 3) {
    out.push({
      id: 'funnel_drafts',
      title: `${fa(draftStage.count)} پیش‌نویس بی‌نصیب`,
      detail: 'صدور پیش‌نویس‌های آماده، درآمد بالقوه را به جریان صدرشده و سپس پرداخت می‌آورد.',
      score: 52,
      tone: 'info',
      cta: 'صدور سریع',
      view: 'invoices',
    })
  }

  // ۱-۸) ریتم هدف ماه — مقایسه سرعت با خط زمان
  const lastMonth = monthly12[monthly12.length - 1]
  if (goal && goal > 0 && monthElapsedPct > 0 && lastMonth) {
    const pacePct = Math.round((lastMonth.paidTotal / goal) * 100)
    if (pacePct < monthElapsedPct - 5) {
      out.push({
        id: 'goal_pace',
        title: 'ریتم هدف زیر خط زمان',
        detail: `${fa(pacePct)}٪ هدف در ${fa(monthElapsedPct)}٪ ماه سپری‌شده — برای رسیدن به هدف، ${faC(Math.max(0, goal - lastMonth.paidTotal))} تومان دیگر لازم است.`,
        score: 50,
        tone: 'info',
        cta: 'گیج هدف',
        view: 'dashboard',
      })
    }
  }

  // ۱-۹) سلامت داده — اسکنر نسخه ۱۰
  if (qualityScore !== null && qualityScore < 80) {
    out.push({
      id: 'data_quality',
      title: 'سلامت داده زیر ۸۰',
      detail: `امتیاز جاری ${fa(qualityScore)} از ۱۰۰ — یافته‌های اسکنر را ببندید تا گزارش‌ها و پیش‌بینی دقیق بمانند.`,
      score: 64,
      tone: 'warning',
      cta: 'سلامت داده',
      view: 'reports',
    })
  }

  // ۱-۱۰) افت غیرعادی پرداخت ماهانه — سیگنال آماری
  const drop = signals.find((s) => s.scope === 'monthly' && s.kind === 'drop')
  if (drop) {
    out.push({
      id: 'monthly_drop',
      title: `افت غیرعادی پرداخت در ${drop.label}`,
      detail: `جمع پرداخت این ماه ${faC(drop.value)} تومان و ${fa(Math.abs(Math.round(drop.z)))} انحراف معیار زیر میانگین است — علت را پیش از ماه بعد پیدا کنید.`,
      score: 58,
      tone: 'warning',
      cta: 'روند درآمد',
      view: 'dashboard',
    })
  }

  // ۱-۱۱) ریزش رو پرداخت ۳۰ روزه در برابر ماه قبل
  if (kpis.paidDeltaPct !== null && kpis.paidDeltaPct <= -25) {
    out.push({
      id: 'paid_drop_30',
      title: 'پرداخت ۳۰ روزه افت کرده',
      detail: `در برابر ماه پیش ${fa(Math.abs(kpis.paidDeltaPct))}٪ کاهش — کمپین پیامکی مشتریان فعال را فعال کنید.`,
      score: 56,
      tone: 'warning',
      cta: 'تحلیلی',
      view: 'reports',
    })
  }

  // ۱-۱۲) کیف پول رقیق — ریسک تمدید خودکار
  if (kpis.walletBalance < 200_000) {
    out.push({
      id: 'wallet_low',
      title: 'کیف پول برای تمدید خودکار رقیق است',
      detail: 'شارژ امروز، تمدید اشتراک را در روز سررسید بدون وقفه نگه می‌دارد.',
      score: 46,
      tone: 'info',
      cta: 'شارژ کیف پول',
      view: 'wallet',
    })
  }

  // ۱-۱۳) همه‌چیز سبز — پیام مثبت انگیزشی
  if (out.length === 0) {
    out.push({
      id: 'all_green',
      title: 'وضعیت مالی سبز است',
      detail: 'هیچ زنگ خطر فعالی وجود ندارد — بهترین لحظه برای رشد: فاکتور جدید، مشتری جدید یا برنامه تکراری.',
      score: 40,
      tone: 'positive',
      cta: 'داشبورد',
      view: 'dashboard',
    })
  }

  return out.sort((a, b) => b.score - a.score).slice(0, 6)
}

// ─── ۲) تخمین زمان تحقق هدف ماه (نسخه ۱۱.۰) ───
// مدل خطی قطعی: سرعت روزانه = پرداخت تا امروز ÷ روزهای سپری‌شده
export type GoalEta = {
  remaining: number
  pacePerDay: number
  /** روزهای باقی‌مانده تا تحقق با سرعت جاری — null یعنی با سرعت صفر غیرقابل تخمین */
  etaDays: number | null
  /** پیش‌بینی درصد تحقق تا پایان ماه با همین سرعت — null یعنی سرعت صفر */
  projectedEndPct: number | null
  onTrack: boolean | null
  narration: string
}

export function goalEta(monthPaid: number, goal: number | null, elapsedDays: number, daysInMonth: number): GoalEta | null {
  if (goal === null || goal <= 0 || elapsedDays <= 0 || daysInMonth <= 0) return null
  const remaining = Math.max(0, goal - monthPaid)
  const pacePerDay = monthPaid / elapsedDays
  const etaDays = pacePerDay > 0 && remaining > 0 ? Math.ceil(remaining / pacePerDay) : remaining === 0 ? 0 : null
  const projectedEndPct = pacePerDay > 0 ? Math.round(((pacePerDay * daysInMonth) / goal) * 100) : null
  const onTrack = projectedEndPct === null ? null : projectedEndPct >= 100
  const narration =
    remaining === 0
      ? 'هدف ماه محقق شده — ادامه سرعت جاری، مازاد می‌سازد.'
      : pacePerDay <= 0
        ? 'هنوز پرداختی در این ماه ثبت نشده — سرعت خط زمان صفر است.'
        : etaDays !== null
          ? `با سرعت جاری (${faC(Math.round(pacePerDay))} تومان در روز)، هدف در ${fa(etaDays)} روز دیگر محقق می‌شود.`
          : 'با سرعت صفر، هدف تا پایان ماه محقق نمی‌شود — اقدام فروش لازم است.'
  return { remaining, pacePerDay, etaDays, projectedEndPct, onTrack, narration }
}

// درصد سپری‌شده ماه میلادی جاری — ورودی اتاق تصمیم و گیج ETA
export function monthElapsedPct(now: Date): { elapsedPct: number; elapsedDays: number; daysInMonth: number } {
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const elapsedDays = Math.min(daysInMonth, Math.max(1, now.getUTCDate()))
  return { elapsedPct: Math.round((elapsedDays / daysInMonth) * 100), elapsedDays, daysInMonth }
}

// ─── ۳) گراف جریان پول برای Sankey (نسخه ۱۱.۰) ───
export type SankeyFlow = {
  nodes: { name: string }[]
  links: { source: number; target: number; value: number }[]
} | null

export function buildSankeyFlow(revenue: number, items: { category: string; amount: number }[], profit: number): SankeyFlow {
  if (!(revenue > 0)) return null
  const nodes: { name: string }[] = [{ name: 'درآمد پرداختی ۱۲ ماه' }]
  const links: { source: number; target: number; value: number }[] = []
  let budget = revenue
  for (const it of items) {
    if (!(it.amount > 0) || budget <= 0) continue
    const value = Math.min(it.amount, budget)
    budget -= value
    nodes.push({ name: EXPENSE_CATEGORY[it.category] ?? it.category })
    links.push({ source: 0, target: nodes.length - 1, value })
  }
  if (budget > 0) {
    nodes.push({ name: profit > 0 ? 'سود خالص' : 'ظرفیت آزاد' })
    links.push({ source: 0, target: nodes.length - 1, value: budget })
  }
  return { nodes, links }
}

// ─── ۴) ماتریس ارزش مشتری — چهار ربع بر میانه‌ها (نسخه ۱۱.۰) ───
export type MatrixPoint = {
  customerId: string
  name: string
  paidTotal: number
  paidCount: number
  lastPaidDays: number
  quadrant: 'champion' | 'rising' | 'watch' | 'dormant'
}

export type MatrixSplit = {
  medianDays: number
  medianValue: number
  tagged: MatrixPoint[]
  narrative: string
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 0 ? Math.round((s[mid - 1] + s[mid]) / 2) : s[mid]
}

export function customerQuadrantSplit(
  points: { customerId: string; name: string; paidTotal: number; paidCount: number; lastPaidDays: number }[],
): MatrixSplit | null {
  if (points.length < 2) return null
  const medianDays = median(points.map((p) => p.lastPaidDays))
  const medianValue = median(points.map((p) => p.paidTotal))
  const tagged: MatrixPoint[] = points.map((p) => {
    const fresh = p.lastPaidDays <= medianDays
    const valuable = p.paidTotal >= medianValue
    const quadrant = fresh && valuable ? 'champion' : fresh ? 'rising' : valuable ? 'watch' : 'dormant'
    return { ...p, quadrant }
  })
  const count = (q: MatrixPoint['quadrant']) => tagged.filter((t) => t.quadrant === q).length
  const champions = count('champion')
  const dormant = count('dormant')
  const narrative = `${fa(champions)} مشتری ستون درآمد در ربع قهرمان و ${fa(dormant)} مشتری پرارزش خفته‌اند — بازفعال‌سازی خفته‌ها ارزان‌ترین رشد است.`
  return { medianDays, medianValue, tagged, narrative }
}

// برچسب فارسی هر ربع + پیشنهاد اقدام
export const QUADRANT_META: Record<MatrixPoint['quadrant'], { label: string; action: string; color: string }> = {
  champion: { label: 'قهرمان', action: 'پرونده ویژه و تخفیف وفاداری', color: '#10b981' },
  rising: { label: 'نوظهور', action: 'فروش مکمل و برنامه تکراری', color: '#a855f7' },
  watch: { label: 'نیازمند توجه', action: 'تماس پیگیری پیش از ریزش', color: '#f59e0b' },
  dormant: { label: 'خفته', action: 'کمپین بازفعال‌سازی پیامکی', color: '#f43f5e' },
}

// ─── ۵) شبکه ماهانه فعالیت — بنیان نقشه حرارتی روزها با هفته شمسی (نسخه ۱۱.۰) ───
// کلید روز YYYY-MM-DD (مبنای UTC هم‌سو با موتور داده)؛ ستون‌ها از شنبه شروع می‌شوند.
export type CalendarCell = {
  key: string
  day: number
  issued: number
  paid: number
  /** سطح شدت ۰..۴ برای رنگ‌بندی — صفر یعنی بی‌فعالیت */
  level: number
} | null

export type ActivityMonthGrid = {
  monthKey: string
  monthLabel: string
  cells: CalendarCell[]
  maxPaid: number
}

function jalaliMonthLong(d: Date): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', year: 'numeric' }).format(d)
  } catch {
    return d.toISOString().slice(0, 7)
  }
}

export function activityMonthGrid(daily: { key: string; issued: number; paid: number }[], now: Date, monthOffset: number): ActivityMonthGrid | null {
  if (daily.length === 0) return null
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth() + monthOffset
  const first = new Date(Date.UTC(new Date(Date.UTC(y, m, 1)).getUTCFullYear(), new Date(Date.UTC(y, m, 1)).getUTCMonth(), 1))
  const monthKey = first.toISOString().slice(0, 7)
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const byKey = new Map(daily.map((d) => [d.key, d]))
  const maxPaid = daily.reduce((a, d) => Math.max(a, d.paid), 0)

  const cells: CalendarCell[] = []
  // ستون هفته شمسی: شنبه=۰ … جمعه=۶ — getUTCDay: یکشنبه=۰ … شنبه=۶
  const colOf = (dow: number) => (dow + 1) % 7
  for (let lead = 0; lead < colOf(first.getUTCDay()); lead++) cells.push(null)
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), day))
    const key = d.toISOString().slice(0, 10)
    const row = byKey.get(key)
    const issued = row?.issued ?? 0
    const paid = row?.paid ?? 0
    const level = paid <= 0 ? (issued > 0 ? 1 : 0) : maxPaid > 0 ? Math.min(4, 1 + Math.floor((paid / maxPaid) * 4)) : 0
    cells.push({ key, day, issued, paid, level: Math.min(level, 4) })
  }
  return { monthKey, monthLabel: jalaliMonthLong(first), cells, maxPaid }
}

// میانگین سری برای روایت کالندر
export function calendarNarrative(grid: ActivityMonthGrid): string {
  const filled = grid.cells.filter((c): c is NonNullable<CalendarCell> => c !== null)
  const activeDays = filled.filter((c) => c.paid > 0).length
  const total = filled.reduce((a, c) => a + c.paid, 0)
  if (activeDays === 0) return `در ${grid.monthLabel} پرداختی ثبت نشده — روزهای فعال با رنگ عمقی‌تر نشان داده می‌شوند.`
  const best = filled.reduce((a, c) => (c.paid > a.paid ? c : a), filled[0])
  return `${fa(activeDays)} روز فعال پرداخت با جمع ${faC(total)} تومان — داغ‌ترین روز، ${fa(best.day)} با ${faC(best.paid)} تومان.`
}
