'use client'

/*
  هشدارهای هوشمند کارا (نسخه ۹.۰) — مدیریت قواعد آستانه‌ای سازمان
  هر قاعده: نوع متریک + آستانه؛ زمان‌بند سرور هر ۶۰ ثانیه مقدار فعلی را می‌سنجد و
  با عبور از آستانه (و دوره خنک‌کاری ۲۴ ساعته) اعلان سازمانی SMART_ALERT می‌سازد.
  خواندن برای همه اعضا؛ ساخت/ویرایش/حذف فقط OWNER/ADMIN (سرور هم اعمال می‌کند).
*/

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { api, ApiClientError } from '@/lib/client/api'
import { formatToman } from '@/lib/money'
import { type AlertRule, type AlertType, type Me } from '@/lib/types'
import { BellRing, Plus, Trash2, Zap } from 'lucide-react'
import { EmptyState, GradientIcon, Loading, SubmitButton } from '../bits'

const faNum = (v: number) => v.toLocaleString('fa-IR')

// برچسب فارسی نوع هشدار — هم‌سو با ALERT_TYPE_FA سمت سرور
const ALERT_TYPE_FA: Record<AlertType, string> = {
  OVERDUE_TOTAL_GT: 'مطالبات سررسیدگذشته',
  UNPAID_COUNT_GT: 'تعداد فاکتورهای باز',
  WALLET_LT: 'موجودی کیف پول',
  CHEQUE_DUE_7D: 'چک دریافتی نزدیک سررسید',
  REVENUE_DROP_PCT: 'افت پرداخت ۳۰ روزه',
  EXPENSE_30D_GT: 'هزینه ۳۰ روز اخیر',
}

// توضیح عملیاتی هر نوع — در دیالوگ ساخت و زیر فهرست
const ALERT_TYPE_DESC: Record<AlertType, string> = {
  OVERDUE_TOTAL_GT: 'وقتی جمع فاکتورهای صادرشده/ارسال‌شده سررسیدگذشته از آستانه بیشتر شود',
  UNPAID_COUNT_GT: 'وقتی تعداد فاکتورهای باز (صادرشده + ارسال‌شده) از حد بگذرد',
  WALLET_LT: 'وقتی موجودی کیف پول کمتر از آستانه شود — مناسب تمدید خودکار اشتراک',
  CHEQUE_DUE_7D: 'وقتی تعداد چک‌های دریافتی که تا ۷ روز آینده سررسید می‌شوند از حد بگذرد',
  REVENUE_DROP_PCT: 'وقتی پرداخت ۳۰ روز اخیر نسبت به ۳۰ روز قبل آن حداقل به این اندازه افت کند',
  EXPENSE_30D_GT: 'وقتی جمع هزینه‌های ۳۰ روز اخیر از آستانه بیشتر شود',
}

// واحد آستانه هر نوع — برای قالب ورودی و نمایش
const ALERT_UNIT_FA: Record<AlertType, { unit: 'toman' | 'count' | 'percent'; hint: string }> = {
  OVERDUE_TOTAL_GT: { unit: 'toman', hint: 'مثلاً ۲۰۰۰۰۰۰۰ تومان' },
  UNPAID_COUNT_GT: { unit: 'count', hint: 'مثلاً ۵ فاکتور' },
  WALLET_LT: { unit: 'toman', hint: 'مثلاً ۳۰۰۰۰۰۰ تومان' },
  CHEQUE_DUE_7D: { unit: 'count', hint: 'مثلاً ۳ چک' },
  REVENUE_DROP_PCT: { unit: 'percent', hint: 'بین ۱ تا ۹۵ درصد' },
  EXPENSE_30D_GT: { unit: 'toman', hint: 'مثلاً ۱۵۰۰۰۰۰۰ تومان' },
}

export function AlertRulesSection({ me }: { me: Me }) {
  const canManage = ['OWNER', 'ADMIN'].includes(me.org?.role ?? '')

  const [rows, setRows] = useState<AlertRule[] | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<AlertRule | null>(null)
  const [saving, setSaving] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)

  // فرم ساخت
  const [type, setType] = useState<AlertType>('OVERDUE_TOTAL_GT')
  const [threshold, setThreshold] = useState('')

  const load = useCallback(async () => {
    try {
      const d = await api.get<{ alerts: AlertRule[] }>('/api/alerts')
      setRows(d.alerts)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای بارگذاری هشدارها')
      setRows([])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const submitCreate = async () => {
    const unit = ALERT_UNIT_FA[type].unit
    const n = unit === 'toman' ? Number((threshold || '').replace(/[^\d]/g, '')) : Number(threshold.replace(/[^\d]/g, ''))
    if (!Number.isFinite(n) || n <= 0) {
      toast.error(unit === 'toman' ? 'آستانه مبلغی باید عدد مثبتی به تومان باشد' : 'آستانه باید عدد مثبتی باشد')
      return
    }
    setSaving(true)
    try {
      await api.post('/api/alerts', { type, threshold: n })
      toast.success('قاعده هشدار ساخته شد — زمان‌بند هر دقیقه آن را می‌سنجد')
      setCreateOpen(false)
      setThreshold('')
      load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ساخت قاعده')
    } finally {
      setSaving(false)
    }
  }

  const toggleActive = async (r: AlertRule) => {
    setTogglingId(r.id)
    try {
      await api.patch(`/api/alerts/${r.id}`, { active: !r.active })
      toast.success(r.active ? 'قاعده غیرفعال شد' : 'قاعده فعال شد')
      load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای تغییر وضعیت')
    } finally {
      setTogglingId(null)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    try {
      await api.del(`/api/alerts/${deleteTarget.id}`)
      toast.success('قاعده هشدار حذف شد')
      setDeleteTarget(null)
      load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای حذف قاعده')
    }
  }

  const formatThreshold = (r: AlertRule): string => {
    const unit = ALERT_UNIT_FA[r.type]?.unit ?? 'toman'
    if (unit === 'percent') return `${faNum(r.threshold)}٪`
    if (unit === 'count') return faNum(r.threshold)
    return `${formatToman(r.threshold)} تومان`
  }

  const activeCount = (rows ?? []).filter((r) => r.active).length

  return (
    <Card className="animate-fade-up">
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2.5 text-base">
          <GradientIcon icon={Zap} tone="amber" />
          <span>هشدارهای هوشمند</span>
          <Badge variant="outline" className="text-[11px]">
            {faNum(activeCount)} فعال از {faNum(rows?.length ?? 0)}
          </Badge>
        </CardTitle>
        <p className="mt-1 text-xs text-muted-foreground">
          قواعد آستانه‌ای را تعریف کنید؛ سرور هر دقیقه مقدار واقعی را می‌سنجد و با عبور از آستانه، اعلان «هشدار هوشمند» برای همه اعضای سازمان می‌فرستد. هر قاعده حداکثر یک‌بار در ۲۴ ساعت اعلان می‌سازد.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {rows === null ? (
          <Loading label="در حال بارگذاری هشدارها..." />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={BellRing}
            title="هنوز قاعده هشداری تعریف نشده است"
            description="مثلاً: «اگر مطالبات سررسیدگذشته از ۲۰ میلیون تومان گذشت خبرم کن» یا «اگر موجودی کیف پول کمتر از ۳ میلیون شد یادآوری کن»."
            action={
              canManage ? (
                <Button onClick={() => setCreateOpen(true)}>
                  <Plus className="me-2 h-4 w-4" />
                  اولین هشدار هوشمند
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border p-3.5 animate-fade-up">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${r.active ? 'bg-amber-500' : 'bg-muted-foreground/40'}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{ALERT_TYPE_FA[r.type] ?? r.type}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    آستانه: <b className="text-foreground">{formatThreshold(r)}</b>
                    {r.lastFiredAt ? ` · آخرین هشدار: ${new Date(r.lastFiredAt).toLocaleDateString('fa-IR')}` : ' · تاکنون فعال نشده'}
                  </p>
                </div>
                {canManage ? (
                  <>
                    <Switch
                      checked={r.active}
                      onCheckedChange={() => void toggleActive(r)}
                      disabled={togglingId === r.id}
                      aria-label={`${r.active ? 'غیرفعال‌سازی' : 'فعال‌سازی'} هشدار ${ALERT_TYPE_FA[r.type] ?? r.type}`}
                    />
                    <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(r)} aria-label={`حذف هشدار ${ALERT_TYPE_FA[r.type] ?? r.type}`}>
                      <Trash2 className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                    </Button>
                  </>
                ) : (
                  <Badge variant="outline" className="text-[10px]">
                    {r.active ? 'فعال' : 'غیرفعال'}
                  </Badge>
                )}
              </div>
            ))}
          </div>
        )}

        {canManage && rows !== null && rows.length > 0 ? (
          <Button variant="outline" size="sm" onClick={() => setCreateOpen(true)} className="mt-1">
            <Plus className="me-1.5 h-4 w-4" />
            هشدار جدید
          </Button>
        ) : null}
      </CardContent>

      {/* دیالوگ ساخت قاعده */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Zap className="h-4 w-4 text-amber-500" aria-hidden />
              هشدار هوشمند جدید
            </DialogTitle>
            <DialogDescription>نوع متریک و آستانه را انتخاب کنید — اعلان‌ها در زنگ اعلان‌ها دیده می‌شوند.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="alert-type">نوع هشدار</Label>
              <Select value={type} onValueChange={(v) => setType(v as AlertType)}>
                <SelectTrigger id="alert-type" aria-label="نوع هشدار هوشمند">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(ALERT_TYPE_FA) as AlertType[]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {ALERT_TYPE_FA[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{ALERT_TYPE_DESC[type]}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="alert-threshold">
                آستانه {ALERT_UNIT_FA[type].unit === 'percent' ? '(درصد)' : ALERT_UNIT_FA[type].unit === 'count' ? '(تعداد)' : '(تومان)'}
              </Label>
              <Input
                id="alert-threshold"
                inputMode="numeric"
                dir="ltr"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                placeholder={ALERT_UNIT_FA[type].hint}
                aria-label="آستانه هشدار"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void submitCreate()
                  }
                }}
              />
              {ALERT_UNIT_FA[type].unit === 'toman' && threshold ? (
                <p className="text-[11px] text-muted-foreground">{formatToman(Number(threshold.replace(/[^\d]/g, '')) || 0)} تومان</p>
              ) : null}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              انصراف
            </Button>
            <SubmitButton loading={saving} onClick={submitCreate}>
              ذخیره قاعده
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* تایید حذف */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>حذف قاعده هشدار «{deleteTarget ? ALERT_TYPE_FA[deleteTarget.type] ?? deleteTarget.type : ''}»؟</AlertDialogTitle>
            <AlertDialogDescription>این قاعده دیگر ارزیابی نمی‌شود و اعلان جدیدی نمی‌سازد. بازگشت‌پذیر نیست.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>انصراف</AlertDialogCancel>
            <AlertDialogAction className="bg-rose-600 text-white hover:bg-rose-700" onClick={confirmDelete}>
              حذف قاعده
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
