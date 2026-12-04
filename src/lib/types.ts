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

export type InvoiceItem = { id: string; description: string; quantity: number; unitPrice: number; total: number }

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