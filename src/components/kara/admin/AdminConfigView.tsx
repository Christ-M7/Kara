'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateFa, formatToman } from '@/lib/money'
import { featureLabel } from '@/lib/labels'
import { type AdminPlan, type TaxRateRow } from '@/lib/types'
import { CalendarClock, Percent, RefreshCcw } from 'lucide-react'
import { Loading, PageHeader, SubmitButton } from '../bits'

type DunningResult = { renewed: number; graced: number; suspended: number }

// پیکربندی: نرخ مالیات، پلن‌ها، اجرای دستی dunning
export function AdminConfigView() {
  const [rates, setRates] = useState<TaxRateRow[] | null>(null)
  const [plans, setPlans] = useState<AdminPlan[] | null>(null)
  const [newRate, setNewRate] = useState('')
  const [savingRate, setSavingRate] = useState(false)
  const [runningDunning, setRunningDunning] = useState(false)

  const load = useCallback(async () => {
    try {
      const [r, p] = await Promise.all([
        api.get<{ rates: TaxRateRow[] }>('/api/admin/tax-rates'),
        api.get<{ plans: AdminPlan[] }>('/api/admin/plans'),
      ])
      setRates(r.rates)
      setPlans(p.plans)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      setRates([])
      setPlans([])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const addRate = async () => {
    const raw = newRate.trim()
    if (!raw) {
      toast.error('مقدار نرخ را وارد کنید (عدد صحیح ۰ تا ۱۰۰)')
      return
    }
    const rate = Number(raw)
    if (!Number.isInteger(rate) || rate < 0 || rate > 100) {
      toast.error('نرخ باید عدد صحیح ۰ تا ۱۰۰ باشد')
      return
    }
    setSavingRate(true)
    try {
      await api.post('/api/admin/tax-rates', { rate })
      toast.success(`نرخ ${rate.toLocaleString('fa-IR')}٪ از همین لحظه اعمال شد`)
      setNewRate('')
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setSavingRate(false)
    }
  }

  const runDunning = async () => {
    setRunningDunning(true)
    try {
      const data = await api.post<{ result: DunningResult }>('/api/admin/dunning')
      toast.success(
        `دوره‌ای انجام شد: ${data.result.renewed.toLocaleString('fa-IR')} تمدید · ${data.result.graced.toLocaleString('fa-IR')} مهلت · ${data.result.suspended.toLocaleString('fa-IR')} تعلیق`,
      )
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setRunningDunning(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="پیکربندی سامانه" description="نرخ مالیات، پلن‌ها و چرخه تمدید اشتراک" />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Percent className="h-4 w-4" />
            نرخ مالیات بر ارزش افزوده
          </CardTitle>
          <CardDescription>نرخ با تاریخ اعمال نگهداری می‌شود؛ فاکتورهای جدید از آخرین نرخ فعال استفاده می‌کنند.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex max-w-md gap-2">
            <Input
              dir="ltr"
              inputMode="numeric"
              placeholder="مثلاً 10"
              value={newRate}
              onChange={(e) => setNewRate(e.target.value)}
              aria-label="نرخ مالیات جدید"
            />
            <SubmitButton onClick={addRate} loading={savingRate}>
              اعمال نرخ جدید
            </SubmitButton>
          </div>
          {rates === null ? (
            <Loading />
          ) : (
            <div className="max-h-48 overflow-y-auto scroll-slim rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>نرخ</TableHead>
                    <TableHead>از تاریخ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rates.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.rate.toLocaleString('fa-IR')}٪</TableCell>
                      <TableCell>{formatDateFa(r.effectiveFrom)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">پلن‌ها و نسخه‌های قیمت</CardTitle>
          <CardDescription>هر تغییر قیمت، نسخه جدید می‌سازد؛ اشتراک‌های فعال به نسخه خودشان قفل می‌مانند.</CardDescription>
        </CardHeader>
        <CardContent>
          {plans === null ? (
            <Loading />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {plans.map((p) => (
                <div key={p.id} className="rounded-lg border p-4">
                  <p className="font-bold">{p.name}</p>
                  <p className="mb-2 text-xs text-muted-foreground" dir="ltr">
                    {p.code}
                  </p>
                  <div className="space-y-2">
                    {p.versions.slice(0, 3).map((v) => (
                      <div key={v.id} className="rounded bg-muted/60 p-2 text-sm">
                        <div className="flex justify-between font-medium">
                          <span>{formatToman(v.price)} تومان</span>
                          <span className="text-xs text-muted-foreground">{formatDateFa(v.effectiveFrom)}</span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {v.features.map((f) => featureLabel(f.key, f.value)).join(' · ')} · {v._count.subscriptions.toLocaleString('fa-IR')} اشتراک
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="h-4 w-4" />
            چرخه تمدید اشتراک (Dunning)
          </CardTitle>
          <CardDescription>
            در عملیات: cron شبانه. در اسکلت: اجرای دستی — تمدید خودکار از کیف پول، در کمبود موجودی مهلت ۷ روزه و سپس تعلیق.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SubmitButton onClick={runDunning} loading={runningDunning}>
            <RefreshCcw className="me-2 h-4 w-4" />
            اجرای دستی چک دوره‌ای
          </SubmitButton>
        </CardContent>
      </Card>
    </div>
  )
}
