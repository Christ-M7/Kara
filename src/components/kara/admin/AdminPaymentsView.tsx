'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateTimeFa, formatToman } from '@/lib/money'
import { TXN_KIND, TXN_STATUS } from '@/lib/labels'
import { type Txn } from '@/lib/types'
import { Check, ReceiptText as ReceiptTextIcon, X } from 'lucide-react'
import { EmptyState, Loading, Money, PageHeader, StatusBadge, SubmitButton } from '../bits'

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
        <Card>
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>سازمان</TableHead>
                    <TableHead>نوع</TableHead>
                    <TableHead>مبلغ</TableHead>
                    <TableHead>روش</TableHead>
                    <TableHead>وضعیت</TableHead>
                    <TableHead className="hidden md:table-cell">زمان</TableHead>
                    <TableHead>اقدام</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {txns.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="font-medium">{t.org?.name ?? '—'}</TableCell>
                      <TableCell>{TXN_KIND[t.kind] ?? t.kind}</TableCell>
                      <TableCell>
                        <Money value={t.amount} />
                      </TableCell>
                      <TableCell className="text-xs">
                        {t.method === 'BANK_TRANSFER' ? 'حواله بانکی' : t.method === 'MOCK_GATEWAY' ? 'درگاه (شبیه‌ساز)' : '—'}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={t.status} label={TXN_STATUS[t.status]} />
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-xs">{formatDateTimeFa(t.createdAt)}</TableCell>
                      <TableCell>
                        {t.kind === 'TOPUP_TRANSFER' && t.status === 'PENDING_APPROVAL' ? (
                          <div className="flex gap-1">
                            <SubmitButton size="sm" className="h-8 bg-emerald-600 hover:bg-emerald-700" loading={busyId === t.id} onClick={() => review(t, 'approve')}>
                              <Check className="me-1 h-3.5 w-3.5" />
                              تایید
                            </SubmitButton>
                            <Button size="sm" variant="outline" className="h-8" onClick={() => review(t, 'reject')} disabled={busyId === t.id}>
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
