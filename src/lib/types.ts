// تایپ‌های مشترک کلاینت — از پاسخ APIها

export type OrgFeatures = { maxUsers: number | null; maxInvoicesPerMonth: number | null; maxCatalogItems: number | null; moadian: string }

export type OrgSubscription = {
  id: string
  planCode: string
  planName: string
  price: number
  status: string
  rawStatus: string
  periodEnd: string
  graceEnd: string | null
  features: OrgFeatures
}

export type Me = {
  user: { id: string; phone: string; name: string | null; systemRole: string }
  needsOrg: boolean
  taxRate: number
  org: {
    id: string
    name: string
    role: string
    status: string
    walletBalance: number
    subscription: OrgSubscription | null
  } | null
}

export type Customer = {
  id: string
  name: string
  phone: string | null
  email: string | null
  note: string | null
  createdAt: string
}

export type InvoiceItem = { id: string; description: string; quantity: number; unitPrice: number; discount?: number; unit?: string | null; total: number }

export type Invoice = {
  id: string
  number: number | null
  status: string
  convertedFromId?: string | null
  hasActivePayLink?: boolean
  subtotal: number
  taxRate: number
  taxAmount: number
  total: number
  createdAt: string
  issueDate: string | null
  dueDate: string | null
  moadianRef: string | null
  moadianStatus: string | null
  moadianSentAt: string | null
  paidAt: string | null
  customer: { name: string }
  items: InvoiceItem[]
  payments?: { id: string; method: string; amount: number; paidAt: string }[]
}

export type LedgerEntry = {
  id: string
  accountCode: string
  debit: number
  credit: number
  createdAt: string
  txn: { kind: string; status: string; method: string | null; createdAt: string }
}

export type Txn = {
  id: string
  kind: string
  status: string
  method: string | null
  gatewayRef: string | null
  amount: number
  meta: string | null
  createdAt: string
  org?: { name: string }
}

export type TicketSummary = {
  id: string
  subject: string
  priority: string
  status: string
  createdAt: string
  user: { phone: string; name: string | null }
  org?: { name: string } | null
  _count: { messages: number }
}

export type TicketMessage = {
  id: string
  body: string
  authorSide: string
  createdAt: string
  author: { phone: string; name: string | null }
}

export type TicketDetail = TicketSummary & { messages: TicketMessage[] }

export type Member = {
  id: string
  role: string
  status: string
  createdAt: string
  user: { id: string; phone: string; name: string | null; status: string }
}

export type PlanRow = {
  versionId: string
  code: string
  name: string
  price: number
  features: Record<string, string>
}

export type AuditLogRow = {
  id: string
  action: string
  entity: string
  entityId: string | null
  createdAt: string
  actor?: { phone: string; name: string | null; systemRole: string } | null
  org?: { name: string } | null
}

export type AdminStats = {
  orgs: number
  users: number
  activeSubs: number
  mrr: number
  pendingTransfers: number
  openTickets: number
  invoicesIssued: number
  walletTotal: number
  recentAudit: AuditLogRow[]
}

export type AdminOrg = {
  id: string
  name: string
  status: string
  createdAt: string
  members: { user: { phone: string; name: string | null } }[]
  wallet: { balance: number } | null
  subscriptions: { planVersion: { plan: { name: string; code: string } } }[]
  _count: { members: number; invoices: number }
  memberCount?: number
}

export type AdminUser = {
  id: string
  phone: string
  name: string | null
  systemRole: string
  status: string
  createdAt: string
  _count: { memberships: number; sessions: number }
}

export type TaxRateRow = { id: string; rate: number; effectiveFrom: string; createdAt: string }

export type AdminPlan = {
  id: string
  code: string
  name: string
  versions: {
    id: string
    price: number
    effectiveFrom: string
    features: { key: string; value: string }[]
    _count: { subscriptions: number }
  }[]
}

export type DashboardData = {
  customersCount: number
  invoicesThisMonth: number
  invoicesTotal: number
  moadianSent: number
  membersCount: number
  walletBalance: number
  hasTopupEver: boolean
}

// ─── داشبورد هوشمند: نمودارها + دستیار AI ───

// یک نقطه از سری روند درآمد ۶ ماه اخیر (مبالغ به تومان)
export type RevenuePoint = { month: string; issued: number; paid: number }

// شمارش فاکتورها بر اساس وضعیت
export type StatusCount = { status: string; count: number }

// مشتری با بیشترین جمع فاکتور
export type TopCustomer = { name: string; total: number }

// الحاق داده نمودارها به پاسخ داشبورد (ترکیب با DashboardData در کلاینت)
export type DashboardCharts = {
  revenueSeries: RevenuePoint[]
  statusCounts: StatusCount[]
  topCustomers: TopCustomer[]
}

// یک بینش دستیار هوشمند — tone: positive=موفقیت، warning=هشدار، info=اطلاع
export type Insight = { title: string; body: string; tone: 'positive' | 'warning' | 'info' }

// پاسخ سرویس بینش‌ها — source نشان می‌دهد خروجی از AI است یا قواعد آفلاین
export type InsightsResponse = { insights: Insight[]; source: 'ai' | 'heuristic' }

// ─── دلتا ۴.۰: کاتالوگ، لینک پرداخت عمومی، نشست‌ها، گزارش تحلیلی، خلاصه حساب ───

export type CatalogItem = {
  id: string
  title: string
  unitPrice: number
  note: string | null
  createdAt: string
}

export type PublicPayInfo = {
  orgName: string
  invoiceNumber: number | null
  status: string
  customerName: string
  dueDate: string | null
  items: { description: string; quantity: number; unitPrice: number; total: number }[]
  subtotal: number
  taxRate: number
  taxAmount: number
  total: number
}

export type SessionInfo = {
  id: string
  current: boolean
  userAgent: string | null
  createdAt: string
  rotatedAt: string | null
  expiresAt: string
}

export type AnalyticsResponse = {
  months: { key: string; label: string; issuedCount: number; issuedTotal: number; paidCount: number; paidTotal: number; overdueCount: number; overdueTotal: number }[]
  topCustomers: { customerId: string; name: string; paidTotal: number; paidCount: number }[]
  avgDaysToPay: number | null
  collectionRatePct: number | null
  overdueTotal: number
  overdueCount: number
  issuedTotalSum: number
  paidTotalSum: number
}

export type CustomerStatement = {
  customer: { id: string; name: string; phone: string | null }
  invoices: { id: string; number: number | null; status: string; subtotal: number; taxRate: number; taxAmount: number; total: number; issueDate: string | null; dueDate: string | null; paidAt: string | null; createdAt: string }[]
  payments: { id: string; invoiceId: string; method: string; amount: number; paidAt: string }[]
  summary: { openBalance: number; paidTotal: number; invoicedTotal: number; invoicesCount: number; paymentsCount: number }
}

// ─── دلتا ۵.۰: اتوماسیون و مدیریت نقدینگی ───

// فاکتور تکراری — items پس از جداسازی JSON در کلاینت
export type Recurrence = {
  id: string
  title: string
  frequency: string
  dayKey: number
  autoIssue: boolean
  active: boolean
  paused: boolean
  nextRunAt: string
  endDate: string | null
  lastRunAt: string | null
  lastStatus: string | null
  runCount: number
  items: { description: string; quantity: number; unitPrice: number; discount?: number; unit?: string | null; total?: number }[]
  subtotal: number
  customer: { id: string; name: string }
  createdAt: string
}

export type RecurrenceRunResult = { processed: number; createdInvoiceIds: string[]; skipped: number; errors: number }

export type Expense = {
  id: string
  title: string
  category: string
  amount: number
  spentAt: string
  note: string | null
  createdAt: string
}

export type ExpensesResponse = { expenses: Expense[]; totalSum: number; count: number }

export type VatReport = {
  month: string
  label: string
  rows: { id: string; number: number | null; status: string; customerName: string; issueDate: string | null; subtotal: number; taxRate: number; taxAmount: number; total: number; moadianRef: string | null }[]
  summary: { invoicesCount: number; subtotalSum: number; discountSum: number; taxSum: number; totalSum: number }
  // نسخه ۶.۰: سری ۱۲ ماهه برای نمودار زمینه مالیات
  series12: VatSeriesPoint[]
}

export type PnlReport = {
  month: string
  label: string
  summary: { revenue: number; expenses: number; profit: number; marginPct: number | null }
  categories: { category: string; amount: number }[]
  series: { key: string; label: string; revenue: number; expenses: number; profit: number }[]
}

export type Cheque = {
  id: string
  direction: string
  partyName: string
  customerId: string | null
  amount: number
  bankName: string
  chequeNo: string
  dueDate: string
  status: string
  note: string | null
  createdAt: string
  updatedAt: string
  customer?: { id: string; name: string } | null
}

export type ChequesResponse = {
  cheques: Cheque[]
  summary: {
    inHandTotal: number
    inHandCount: number
    receivedInHandTotal: number
    receivedInHandCount: number
    issuedInHandTotal: number
    issuedInHandCount: number
    dueIn30Total: number
    dueIn30Count: number
    bouncedTotal: number
    bouncedCount: number
  }
}

export type AssistantChatResponse = { reply: string; source: 'ai' | 'heuristic' }

export type OrgImportResult = {
  orgId: string
  orgName: string
  counts: { customers: number; invoices: number; items: number; payments: number; expenses: number; cheques: number }
}

// ─── نسخه ۶.۰: موتور بصری هوشمند — قرارداد داده نمودارها ───

// نقطه روزانه — ورودی/پرداخت هر روز (۳۰ روز اخیر)
export type ChartDailyPoint = { key: string; label: string; issued: number; paid: number }

// نقطه ماهانه — شمارش و مبلغ + نرخ وصول + درصد تغییر نسبت به ماه قبل
export type ChartMonthPoint = {
  key: string
  label: string
  issuedCount: number
  issuedTotal: number
  paidCount: number
  paidTotal: number
  collectionPct: number | null
  deltaPct: number | null
}

// ترکیب وضعیت — تعداد و جمع مبلغ هر وضعیت
export type ChartStatusPoint = { status: string; count: number; total: number }

// مشتری برتر بر پایه پرداخت
export type ChartTopCustomer = { customerId: string; name: string; paidTotal: number; paidCount: number }

// سبد سنی مطالبات
export type ChartAgingTotals = { current: number; d1_30: number; d31_60: number; d61_90: number; d90plus: number }
export type ChartAging = {
  totals: ChartAgingTotals
  grandTotal: number
  count: number
  top: { customerId: string; name: string; total: number }[]
}

// مالیات ارزش افزوده ماهانه — سری ۱۲ ماهه برای نمودار
export type ChartVatPoint = { key: string; label: string; taxSum: number; totalSum: number }

// سناریوی پیش‌بینی جریان نقدی — همان قرارداد computeForecast
export type ChartForecastScenario = { horizon: number; pessimistic: number; expected: number; optimistic: number }
export type ChartForecastMetrics = {
  paidRevenue30d: number
  runRate30: number
  avgDaysToPay: number | null
  receivablesTotal: number
  receivablesCount: number
  overdueTotal: number
  overdueCount: number
}

// KPIهای روایی موتور بصری — برای زیرنویس هوشمند نمودارها
export type ChartsKpis = {
  walletBalance: number
  unpaidTotal: number
  unpaidCount: number
  overdueTotal: number
  overdueCount: number
  paid30d: number
  paid30dPrev: number
  paidDeltaPct: number | null
  avgDaysToPay: number | null
  collectionRatePct: number | null
  bestMonthLabel: string | null
  bestMonthTotal: number
}

// پاسخ واحد /api/reports/charts — همه‌چیز با یک فراخوانی (نسخه ۹.۰: + آبشاری، فصلی، هم‌گروهی، سیگنال‌ها)
export type ChartsResponse = {
  daily30: ChartDailyPoint[]
  monthly12: ChartMonthPoint[]
  statusCounts: ChartStatusPoint[]
  statusMonthly: ChartStatusMonthlyPoint[]
  topCustomers: ChartTopCustomer[]
  expenseCategories: { category: string; amount: number }[]
  aging: ChartAging
  vat12: ChartVatPoint[]
  pnlSeries: ChartPnlPoint[]
  forecast: { metrics: ChartForecastMetrics; scenarios: ChartForecastScenario[]; narrative: string[] }
  // نسخه ۹.۰ — تحلیلگر پیش‌بین
  waterfall: ChartWaterfall
  seasonality: ChartSeasonPoint[]
  cohorts: ChartCohort[]
  signals: ChartSignal[]
  kpis: ChartsKpis
  // نسخه ۱۰.۰ — نسل سوم چارت هوشمند
  funnel: ChartFunnel
  scatter: ChartScatter
  // نسخه ۱۱.۰ — نسل چهارم چارت هوشمند
  daily90: ChartDailyPoint[]
  mixMonthly: ChartMixPoint[]
  moneyFlow: ChartMoneyFlow
  customerMatrix: ChartCustomerMatrixPoint[]
  // نسخه ۱۲.۰ — نسل پنجم: اجتماع پیش‌بینی، تجمعی دوازده‌ماهه، هیستوگرام مبالغ
  ensemble: ChartEnsemble
  yoy: ChartYoyPoint[]
  histogram: ChartHistogramBucket[]
}

// سری ماهانه هر وضعیت — بنیان کراس‌فیلتر تعاملی (نسخه ۸.۰)
// PAID با بنیاد paidAt هم‌سو با سری پرداخت؛ ISSUED/SENT با بنیاد صدور هم‌سو با سری صادرشده
export type ChartStatusMonthlyPoint = {
  status: string
  points: { key: string; label: string; total: number }[]
}

// نقطه سود و زیان ماهانه — هم‌سو با گزارش P&L (درآمد شناخته‌شده مبنای نقدی − هزینه)
export type ChartPnlPoint = { key: string; label: string; revenue: number; expenses: number; profit: number }

// ─── چارت‌ساز هوشمند (نسخه ۸.۰ + نمای ۹.۰) — دستور امن whitelist‌شده ───
export type AiChartView =
  | 'revenue_trend'
  | 'daily_activity'
  | 'status_mix'
  | 'top_customers'
  | 'expense_mix'
  | 'aging'
  | 'vat_trend'
  | 'forecast'
  | 'pnl'
  // نسخه ۹.۰: آبشاری سود و زیان، فصلی‌بودن، هم‌گروهی نگهداشت
  | 'waterfall'
  | 'seasonality'
  | 'cohorts'
  // نسخه ۱۰.۰: قیف چرخه، نقشه درختی هزینه، پراکندگی وصول، گیج هدف
  | 'funnel'
  | 'treemap'
  | 'scatter'
  | 'gauge'
  // نسخه ۱۱.۰: جریان پول، ماتریس ارزش مشتری، ترکیب وصول، تقویم فعالیت
  | 'money_flow'
  | 'customer_matrix'
  | 'revenue_mix'
  | 'activity_calendar'
  // نسخه ۱۲.۰: پیش‌بینی اجتماع، تجمعی سال‌بهماه قبل، هیستوگرام مبالغ
  | 'ensemble'
  | 'yoy_cumulative'
  | 'invoice_histogram'

export type AiChartSpec = {
  view: AiChartView
  chartType: 'area' | 'bar' | 'line' | 'donut' | 'radial'
  range: 6 | 12
  title: string
  narration: string | null
  interpretation: string
  source: 'ai' | 'rules'
}

export type AiChartResponse = {
  spec: AiChartSpec
  suggestions: string[]
}

// الحاق سری ۱۲ ماهه مالیات به پاسخ گزارش دوره‌ای VAT
export type VatSeriesPoint = { key: string; label: string; taxSum: number; totalSum: number }

// ─────────────────────────────────────────────────────────────────────────────
// نسخه ۹.۰ — «تحلیلگر پیش‌بین کارا»: چارت آبشاری، فصلی‌بودن، هم‌گروهی،
// سیگنال هوشمند، تحلیل AI هر چارت، سلامت مشتری و هشدارهای هوشمند
// ─────────────────────────────────────────────────────────────────────────────

// چارت آبشاری سود و زیان ۱۲ ماهه — درآمد → هزینه به تفکیک دسته → سود خالص
export type ChartWaterfall = {
  revenue: number
  expenses: number
  profit: number
  marginPct: number | null
  items: { category: string; amount: number }[]
}

// نقطه فصلی‌بودن — تجمیع کل تاریخچه بر شماره ماه شمسی (۱=فروردین تا ۱۲=اسفند)
export type ChartSeasonPoint = { month: number; label: string; paid: number; issued: number; orders: number }

// هم‌گروهی نگهداشت مشتریان — درصد مشتریان هم‌گروه که در ماه‌های بعد هم پرداخت داشته‌اند
export type ChartCohortPoint = { offset: number; retainedCount: number; pct: number }
export type ChartCohort = { key: string; label: string; size: number; cells: ChartCohortPoint[] }

// نظرسنجی سیگنال‌های هوشمند — ناهنجاری آماری سری پرداخت (خروجی ثانویه موتور داده)
export type ChartSignal = { scope: 'monthly' | 'daily'; label: string; value: number; z: number; kind: 'spike' | 'drop' }

// ─────────────────────────────────────────────────────────────────────────────
// نسخه ۱۰.۰ — «نسل سوم چارت هوشمند»: قیف چرخه فاکتور + پراکندگی مبلغ × روز وصول
// ─────────────────────────────────────────────────────────────────────────────

// مرحله قیف چرخه فاکتور — خروجی buildFunnel موتور هوشمند
export type ChartFunnelStage = {
  key: string
  label: string
  count: number
  total: number
  pctOfFirst: number | null
  pctOfPrev: number | null
}

export type ChartFunnel = {
  stages: ChartFunnelStage[]
  canceledCount: number
  narrative: string
}

// نقطه پراکندگی وصول — x = روز (وصول یا از صدور)، y = مبلغ؛ برچسب برای تولتیپ
export type ChartScatterPoint = {
  x: number
  y: number
  kind: 'paid' | 'open'
  label: string
  monthLabel: string
}

export type ChartScatter = {
  points: ChartScatterPoint[]
  /** همبستگی پیرسون روی نمونه‌های پرداخت‌شده — null یعنی نمونه کافی نیست */
  r: number | null
  narrative: string
  paidSamples: number
}

// ─────────────────────────────────────────────────────────────────────────────
// نسخه ۱۱.۰ — «نسل چهارم چارت هوشمند»: جریان پول Sankey، ماتریس ارزش مشتری،
// ترکیب وصول ماهانه و تقویم فعالیت ۹۰ روزه + اتاق تصمیم
// ─────────────────────────────────────────────────────────────────────────────

// گراف جریان پول — گره‌ها و پیوندهای Sankey؛ null یعنی درآمد صفر است
export type ChartMoneyFlow = {
  nodes: { name: string }[]
  links: { source: number; target: number; value: number }[]
} | null

// نقطه ترکیب وصول ماهانه — پرداخت‌شده در برابر در انتظار وصول
export type ChartMixPoint = { key: string; label: string; paid: number; pending: number }

// نقطه ماتریس ارزش مشتری — x = روز از آخرین پرداخت، y = جمع پرداخت ۱۲ ماه، z = تعداد پرداخت
export type ChartCustomerMatrixPoint = {
  customerId: string
  name: string
  paidTotal: number
  paidCount: number
  lastPaidDays: number
}

// کارت اقدام اتاق تصمیم — خروجی موتور محض src/lib/advisor.ts
export type AdvisorAction = {
  id: string
  title: string
  detail: string
  score: number
  tone: 'critical' | 'warning' | 'positive' | 'info'
  cta: string
  view: string
}

// ─────────────────────────────────────────────────────────────────────────────
// نسخه ۱۲.۰ — «نسل پنجم چارت هوشمند»: پیش‌بینی اجتماع سه‌مدله با آزمون پیوسته،
// تجمعی دوازده‌ماهه در برابر سال قبل و هیستوگرام توزیع مبالغ
// ─────────────────────────────────────────────────────────────────────────────

// مدل عضو اجتماع — خروجی موتور محض src/lib/ensemble.ts
export type ChartEnsembleModel = {
  key: 'linear' | 'ses' | 'seasonal'
  label: string
  mape: number | null
  points: { step: number; value: number }[]
}

export type ChartEnsemble = {
  models: ChartEnsembleModel[]
  blend: { step: number; value: number; lower: number; upper: number }[]
  weights: { linear: number; ses: number; seasonal: number }
  bestModel: 'linear' | 'ses' | 'seasonal' | null
  mapeBlend: number | null
  narrative: string[]
}

// نقطه تجمعی دوازده‌ماهه — جریان فعلی در برابر دوره هم‌طول سال قبل
export type ChartYoyPoint = { key: string; label: string; current: number; past: number }

// سبد هیستوگرام مبالغ فاکتورهای پرداخت‌شده
export type ChartHistogramBucket = { key: string; label: string; count: number }

// ─── اسکنر سلامت داده (نسخه ۱۰.۰) — قرارداد پاسخ API ───
export type QualityResponse = { report: QualityReportLike }
// امضای ساختاری همان QualityReport در موتور هوشمند — بدون وابستگی import
export type QualityReportLike = {
  score: number
  findings: { code: string; severity: 'high' | 'medium' | 'low'; title: string; detail: string; count: number }[]
  passed: number
  totalChecks: number
  narrative: string
}

// ─── شبیه‌ساز سناریو (نسخه ۱۰.۰) — محاسبه سمت کلاینت با موتور محض ───
export type ScenarioParamsLike = {
  priceDeltaPct: number
  collectionDeltaPct: number
  customerGrowthPct: number
}

// ─── تحلیل هوشمند هر چارت (نسخه ۹.۰) ───
// عکس برداری سبک داده چارت — فقط عدد و برچسب، بدون هیچ رشته دلخواه اجرایی
export type ChartInsightSnapshot = {
  labels?: string[]
  series?: { name: string; values: (number | null)[] }[]
  kpis?: Record<string, number | null>
}

export type ChartInsightResponse = { text: string; source: 'ai' | 'rules' }

// ─── سلامت مشتری (نسخه ۹.۰) ───
export type CustomerHealthRow = {
  customerId: string
  name: string
  score: number
  grade: 'excellent' | 'good' | 'watch' | 'critical'
  components: { recency: number; frequency: number; volume: number; discipline: number }
  riskPenalty: number
  daysSinceLastPaid: number | null
  paidCount12: number
  paidTotal12: number
  openTotal: number
  overdueTotal: number
  avgDaysToPay: number | null
}

export type CustomerHealthResponse = {
  rows: CustomerHealthRow[]
  summary: { excellent: number; good: number; watch: number; critical: number; avgScore: number | null }
}

// ─── هشدارهای هوشمند (نسخه ۹.۰) ───
export type AlertType =
  | 'OVERDUE_TOTAL_GT'
  | 'UNPAID_COUNT_GT'
  | 'WALLET_LT'
  | 'CHEQUE_DUE_7D'
  | 'REVENUE_DROP_PCT'
  | 'EXPENSE_30D_GT'

export type AlertRule = {
  id: string
  type: AlertType
  threshold: number
  active: boolean
  lastFiredAt: string | null
  lastValue: number | null
  createdAt: string
}
