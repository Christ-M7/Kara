import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'

/*
  جستجوی هوشمند سراسری سازمان (دلتا ۳.۰-۱)
  یک پرس‌وجوی موازی روی سه موجودیت سازمان — مشتری/فاکتور/تیکت — با ایزوله‌سازی کامل orgId.
  برای هر گروه حداکثر ۵ نتیجه؛ کوئری حداقل ۲ نویسه برای جلوگیری از دام نتایج.
  شماره با جستجوی contains پیدا می‌شود؛ ارقام فارسی/عربی قبل از پرس‌وجو نرمال‌سازی می‌شوند.
  جستجوی شماره فاکتور فقط وقتی فعال است که عبارت کاملاً عددی باشد.
  دلتا ۵.۰-ب: پرس‌وجوی عددی، مبلغ کل فاکتور را هم جستجو می‌کند (contains روی ارقام —
  ۴۹۵۰ فاکتور ۴٬۹۵۰٬۰۰۰ تومانی را پیدا می‌کند) با اسکن درون‌حافظه‌ای ۱۰۰ فاکتور اخیر.
*/

// نرمال‌سازی ارقام فارسی/عربی به لاتین (برای جستجوی شماره)
function normalizeDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
}

// نوع نتیجه واحد پالت فرمان
export type SearchResult = {
  type: 'customer' | 'invoice' | 'ticket'
  id: string
  title: string
  subtitle: string
}

const GROUP_LIMIT = 5

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const raw = req.nextUrl.searchParams.get('q')?.trim() ?? ''
    const q = normalizeDigits(raw)
    const asNumber = /^\d+$/.test(q) ? Number(q) : null

    // باگ رفع‌شده (۳.۰-۱-a): شماره فاکتورها اعداد کوچک ترتیبی‌اند (۱، ۲، ۳…)
    // کوئری کاملاً عددی با ۱ نویسه هم مجاز است؛ متن حداقل ۲ نویسه لازم دارد
    const minLen = asNumber !== null ? 1 : 2
    if (q.length < minLen) {
      throw new ApiError(
        minLen === 1 ? 'عدد جستجو باید حداقل ۱ رقم باشد' : 'عبارت جستجو باید حداقل ۲ نویسه باشد',
        400,
        'BAD_QUERY',
      )
    }
    if (q.length > 64) {
      throw new ApiError('عبارت جستجو حداکثر ۶۴ نویسه است', 400, 'BAD_QUERY')
    }

    // سه پرس‌وجوی موازی — هر یک محدود به سازمان کاربر
    const invoiceSelect = {
      id: true,
      number: true,
      status: true,
      total: true,
      customer: { select: { name: true } },
    } as const
    // نوع ردیف فاکتور انتخابی — مشترک بین کوئری اصلی و اسکن مبلغ تا اتحاد نوع حفظ شود
    type SelectedInvoice = {
      id: string
      number: number | null
      status: string
      total: bigint
      customer: { name: string }
    }
    const [customers, invoices, tickets, amountScan] = await Promise.all([
      db.customer.findMany({
        where: {
          orgId: org.id,
          deletedAt: null,
          OR: [{ name: { contains: q } }, { phone: { contains: q } }, ...(q.includes('@') ? [{ email: { contains: q } }] : [])],
        },
        orderBy: { createdAt: 'desc' },
        take: GROUP_LIMIT,
        select: { id: true, name: true, phone: true, email: true },
      }),
      db.invoice.findMany({
        where: {
          orgId: org.id,
          OR: [
            ...(asNumber !== null ? [{ number: asNumber }] : []),
            { customer: { is: { name: { contains: q } } } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: GROUP_LIMIT,
        select: invoiceSelect,
      }),
      db.ticket.findMany({
        where: { orgId: org.id, subject: { contains: q } },
        orderBy: { createdAt: 'desc' },
        take: GROUP_LIMIT,
        select: { id: true, subject: true, status: true, priority: true },
      }),
      // دلتا ۵.۰-ب: اسکن مبلغ فاکتور برای پرس‌وجوی عددی — ۱۰۰ رکورد اخیر درون‌حافظه
      asNumber !== null
        ? db.invoice.findMany({
            where: { orgId: org.id },
            orderBy: { createdAt: 'desc' },
            take: 100,
            select: invoiceSelect,
          })
        : Promise.resolve([] as SelectedInvoice[]),
    ])

    // ادغام نتایج مبلغ با نتایج شماره/نام — بدون تکرار، سقف GROUP_LIMIT
    const mergedInvoices = [...invoices]
    for (const inv of amountScan) {
      if (mergedInvoices.length >= GROUP_LIMIT) break
      if (mergedInvoices.some((m) => m.id === inv.id)) continue
      if (String(inv.total).includes(q)) mergedInvoices.push(inv)
    }

    const results: SearchResult[] = [
      ...customers.map((c) => ({
        type: 'customer' as const,
        id: c.id,
        title: c.name,
        subtitle: c.phone ?? c.email ?? 'مشتری',
      })),
      ...mergedInvoices.map((inv) => ({
        type: 'invoice' as const,
        id: inv.id,
        title: inv.number ? `فاکتور شماره ${inv.number.toLocaleString('fa-IR')}` : 'فاکتور پیش‌نویس',
        subtitle: `${inv.customer.name} · ${Number(inv.total).toLocaleString('fa-IR')} تومان`,
      })),
      ...tickets.map((t) => ({
        type: 'ticket' as const,
        id: t.id,
        title: t.subject,
        subtitle: `تیکت ${t.priority === 'HIGH' ? 'فوری' : t.priority === 'LOW' ? 'کم‌اهمیت' : 'عادی'}`,
      })),
    ]

    return jsonOk({ results, total: results.length })
  })
}
