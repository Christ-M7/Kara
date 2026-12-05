'use client'

/*
  سند فاکتور رسمی قابل چاپ (دلتا ۳.۰-۲)
  این سند فقط هنگام چاپ نمایان می‌شود (CSS مخصوص چاپ در globals.css).
  چیدمان رسمی A4 فارسی RTL: سربرگ فروشنده، خریدار، اقلام، جمع‌ها با مبلغ به حروف،
  کد رهگیری مؤدیان و مهر وضعیت — مناسب چاپ و «ذخیره به‌عنوان PDF» از دیالوگ چاپ مرورگر.
*/

import { formatToman, formatDateFa, amountToFaWords } from '@/lib/money'
import { type Invoice } from '@/lib/types'
import { INVOICE_STATUS } from '@/lib/labels'

export function InvoicePrint({ invoice, orgName }: { invoice: Invoice; orgName: string }) {
  const faNum = (v: number) => v.toLocaleString('fa-IR')
  const paid = invoice.status === 'PAID'
  // دلتا ۴.۰-۱: سند پیشفاکتور — عنوان و برچسب وضعیت متناسب با نوع سند
  const docTitle = invoice.status === 'QUOTE' ? 'پیشفاکتور فروش' : 'فاکتور فروش'

  return (
    <div className="print-area" dir="rtl" aria-hidden>
      {/* سربرگ */}
      <div className="flex items-start justify-between border-b-2 border-black pb-4">
        <div>
          <h1 className="text-2xl font-extrabold">{docTitle}</h1>
          <p className="mt-1 text-sm">شماره: {invoice.number ? faNum(invoice.number) : 'پیش‌نویس'}</p>
          <p className="text-sm">تاریخ صدور: {formatDateFa(invoice.issueDate ?? invoice.createdAt)}</p>
          {invoice.dueDate ? <p className="text-sm">سررسید: {formatDateFa(invoice.dueDate)}</p> : null}
        </div>
        <div className="text-end">
          <p className="text-lg font-extrabold">{orgName}</p>
          <p className="mt-1 text-xs">صادره از پلتفرم اداره مجازی کسب‌وکار «کارا»</p>
          {invoice.moadianRef ? <p className="mt-1 text-xs">کد رهگیری مؤدیان: {invoice.moadianRef}</p> : null}
        </div>
      </div>

      {/* فروشنده / خریدار */}
      <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
        <div className="rounded border border-black/40 p-3">
          <p className="mb-1 font-bold">فروشنده</p>
          <p>{orgName}</p>
        </div>
        <div className="rounded border border-black/40 p-3">
          <p className="mb-1 font-bold">خریدار</p>
          <p>{invoice.customer.name}</p>
        </div>
      </div>

      {/* اقلام */}
      <table className="mt-4 w-full border-collapse text-sm">
        <thead>
          <tr className="bg-black/5">
            <th className="border border-black/40 p-2 text-start">#</th>
            <th className="border border-black/40 p-2 text-start">شرح کالا یا خدمات</th>
            <th className="border border-black/40 p-2 text-start">تعداد</th>
            <th className="border border-black/40 p-2 text-start">قیمت واحد (تومان)</th>
            <th className="border border-black/40 p-2 text-start">تخفیف</th>
            <th className="border border-black/40 p-2 text-start">جمع (تومان)</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((it, i) => (
            <tr key={it.id}>
              <td className="border border-black/40 p-2">{faNum(i + 1)}</td>
              <td className="border border-black/40 p-2">
                {it.description}
                {it.unit ? ` (${it.unit})` : ''}
              </td>
              <td className="border border-black/40 p-2">{faNum(it.quantity)}</td>
              <td className="border border-black/40 p-2">{formatToman(it.unitPrice)}</td>
              <td className="border border-black/40 p-2">{it.discount ? `${faNum(it.discount)}٪` : '—'}</td>
              <td className="border border-black/40 p-2">{formatToman(it.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* جمع‌ها + مبلغ به حروف */}
      <div className="mt-4 grid grid-cols-2 gap-4">
        <div className="rounded border border-black/40 p-3 text-sm">
          <p className="font-bold">مبلغ به حروف</p>
          <p className="mt-1 leading-6">{amountToFaWords(invoice.total)}</p>
          <p className="mt-2 font-bold">وضعیت تسویه</p>
          <p className="mt-1">{INVOICE_STATUS[invoice.status] ?? invoice.status}{paid && invoice.paidAt ? ` — در تاریخ ${formatDateFa(invoice.paidAt)}` : ''}</p>
        </div>
        <div className="rounded border border-black/40 p-3 text-sm">
          <div className="flex justify-between py-0.5">
            <span>جمع اقلام</span>
            <span>{formatToman(invoice.subtotal)} تومان</span>
          </div>
          <div className="flex justify-between py-0.5">
            <span>مالیات بر ارزش افزوده ({faNum(invoice.taxRate)}٪)</span>
            <span>{formatToman(invoice.taxAmount)} تومان</span>
          </div>
          <div className="mt-1 flex justify-between border-t border-black/40 pt-1 text-base font-extrabold">
            <span>مبلغ قابل پرداخت</span>
            <span>{formatToman(invoice.total)} تومان</span>
          </div>
        </div>
      </div>

      {/* امضا + پانویس */}
      <div className="mt-8 grid grid-cols-2 gap-4 text-sm">
        <div className="border-t border-black/60 pt-2 text-center">مهر و امضای فروشنده</div>
        <div className="border-t border-black/60 pt-2 text-center">مهر و امضای خریدار</div>
      </div>
      <p className="mt-6 text-center text-[10px]">
        این سند به‌صورت الکترونیکی توسط پلتفرم کارا تولید شده است — {formatDateFa(new Date())}
      </p>
    </div>
  )
}
