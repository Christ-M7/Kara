'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateTimeFa } from '@/lib/money'
import { TXN_KIND, TXN_STATUS } from '@/lib/labels'
import { type Txn } from '@/lib/types'
import { Check, ReceiptText as ReceiptTextIcon, X } from 'lucide-react'
import { EmptyState, Loading, Money, PageHeader, StatusBadge, SubmitButton } from '../bits'

// کلاس هدر و ردیف جدول در زبان «آرورا»
const TH = 'bg-muted/50 text-muted-foreground text-xs'
const TR = 'hover:bg-muted/40 transition'

// مدیریت تراکنش‌ها — تایید/رد حواله بانکی با نقش مالی
export function AdminPaymentsView() {
  const [txns, setTxns] = useState<Txn[] | null>(null)
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const suffix = statusFilter === 'ALL' ? '' : `?status=${statusFilter}`
      const data = await api.get<{ txns: Txn[] }>(`/api/admin/payments${suffix}`)
      setTxns(data.txns)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      setTxns([])
    }
  }, [statusFilter])

  useEffect(() => {
    load()
  }, [load])

  const review = async (txn: Txn, action: 'approve' | 'reject') => {
    setBusyId(txn.id)
    try {
      await api.post(`/api/admin/payments/${txn.id}`, { action })
      toast.success(action === 'approve' ? 'حواله تایید و کیف پول شارژ شد' : 'حواله رد شد')
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div>
      <div className="aurora" aria-hidden />

      <PageHeader title="تراکنش‌ها" description="شارژهای درگاه و حواله‌های بانکی — تایید با نقش مالی">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-44" aria-label="فیلتر وضعیت تراکنش">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">همه وضعیت‌ها</SelectItem>
            {Object.entries(TXN_STATUS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PageHeader>

      {txns === null ? (
        <Loading />
      ) : txns.length === 0 ? (
        <EmptyState icon={ReceiptTextIcon} title="تراکنشی یافت نشد" description="با شارژ کیف پول یا ثبت حواله، اولین تراکنش‌ها ایجاد می‌شوند." />
      ) : (
        <Card className="animate-fade-up">
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={TH}>سازمان</TableHead>
                    <TableHead className={TH}>نوع</TableHead>
                    <TableHead className={TH}>مبلغ</TableHead>
                    <TableHead className={TH}>روش</TableHead>
                    <TableHead className={TH}>وضعیت</TableHead>
                    <TableHead className={`hidden md:table-cell ${TH}`}>زمان</TableHead>
                    <TableHead className={TH}>اقدام</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {txns.map((t) => (
                    <TableRow key={t.id} className={TR}>
                      <TableCell className="font-medium">{t.org?.name ?? '—'}</TableCell>
                      <TableCell>{TXN_KIND[t.kind] ?? t.kind}</TableCell>
                      <TableCell>
                        <Money value={t.amount} className="font-semibold" />
                      </TableCell>
                      <TableCell className="text-xs">
                        {t.method === 'BANK_TRANSFER' ? 'حواله بانکی' : t.method === 'MOCK_GATEWAY' ? 'درگاه (شبیه‌ساز)' : '—'}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={t.status} label={TXN_STATUS[t.status]} />
                      </TableCell>
                      <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{formatDateTimeFa(t.createdAt)}</TableCell>
                      <TableCell>
                        {t.kind === 'TOPUP_TRANSFER' && t.status === 'PENDING_APPROVAL' ? (
                          <div className="flex gap-1">
                            {/* تایید زمردی و رد گلبهی — هر دو با aria-label فارسی */}
                            <SubmitButton
                              size="sm"
                              className="h-8 gradient-emerald border-0 text-white"
                              loading={busyId === t.id}
                              onClick={() => review(t, 'approve')}
                              aria-label="تایید حواله بانکی"
                            >
                              <Check className="me-1 h-3.5 w-3.5" />
                              تایید
                            </SubmitButton>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                              onClick={() => review(t, 'reject')}
                              disabled={busyId === t.id}
                              aria-label="رد حواله بانکی"
                            >
                              <X className="me-1 h-3.5 w-3.5" />
                              رد
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
