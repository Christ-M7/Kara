'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateFa, formatToman } from '@/lib/money'
import { type AdminOrg } from '@/lib/types'
import { Building2, Search } from 'lucide-react'
import { EmptyState, Loading, PageHeader, StatusBadge } from '../bits'

// کلاس هدر و ردیف جدول در زبان «آرورا»
const TH = 'bg-muted/50 text-muted-foreground text-xs'
const TR = 'hover:bg-muted/40 transition'

// فهرست سازمان‌های سامانه — تعلیق فقط با ابرادمین
export function AdminOrgsView({ systemRole }: { systemRole: string }) {
  const [orgs, setOrgs] = useState<AdminOrg[] | null>(null)
  const [q, setQ] = useState('')
  const [reloadTick, setReloadTick] = useState(0)
  const isSuperadmin = systemRole === 'SUPERADMIN'

  // جستجو با debounce + گارد ترتیب؛ reloadTick برای تازه‌سازی پس از اقدام ادمین
  const seqRef = useRef(0)
  useEffect(() => {
    const seq = ++seqRef.current
    const timer = setTimeout(async () => {
      try {
        const data = await api.get<{ orgs: AdminOrg[] }>(`/api/admin/orgs?q=${encodeURIComponent(q)}`)
        if (seqRef.current === seq) setOrgs(data.orgs)
      } catch (e) {
        if (seqRef.current === seq) {
          toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
          setOrgs([])
        }
      }
    }, reloadTick === 0 ? 300 : 0)
    return () => clearTimeout(timer)
  }, [q, reloadTick])

  const toggleStatus = async (org: AdminOrg) => {
    const nextStatus = org.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
    try {
      await api.patch(`/api/admin/orgs/${org.id}`, { status: nextStatus })
      toast.success(nextStatus === 'SUSPENDED' ? 'سازمان تعلیق شد' : 'سازمان فعال شد')
      setReloadTick((t) => t + 1)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    }
  }

  return (
    <div>
      <div className="aurora" aria-hidden />

      <PageHeader title="سازمان‌ها" description="همه مستأجرهای سامانه">
        <div className="relative">
          <Search className="absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="جستجوی نام سازمان..."
            className="w-56 pe-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </PageHeader>

      {orgs === null ? (
        <Loading />
      ) : orgs.length === 0 ? (
        <EmptyState icon={Building2} title="سازمانی ثبت نشده است" description="با ثبت‌نام اولین سازمان، فهرست مستأجرها اینجا شکل می‌گیرد." />
      ) : (
        <Card className="animate-fade-up">
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={TH}>نام</TableHead>
                    <TableHead className={TH}>مالک</TableHead>
                    <TableHead className={TH}>اعضا</TableHead>
                    <TableHead className={TH}>فاکتورها</TableHead>
                    <TableHead className={TH}>پلن</TableHead>
                    <TableHead className={TH}>موجودی</TableHead>
                    <TableHead className={TH}>وضعیت</TableHead>
                    <TableHead className={`hidden md:table-cell ${TH}`}>ایجاد</TableHead>
                    {isSuperadmin ? <TableHead className={TH}>اقدام</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orgs.map((o) => (
                    <TableRow key={o.id} className={TR}>
                      <TableCell className="font-medium">{o.name}</TableCell>
                      <TableCell dir="ltr">{o.members[0]?.user.phone ?? '—'}</TableCell>
                      <TableCell>{(o.memberCount ?? o._count.members).toLocaleString('fa-IR')}</TableCell>
                      <TableCell>{o._count.invoices.toLocaleString('fa-IR')}</TableCell>
                      <TableCell>{o.subscriptions[0]?.planVersion.plan.name ?? '—'}</TableCell>
                      <TableCell className="font-semibold">{formatToman(o.wallet?.balance ?? 0)}</TableCell>
                      <TableCell>
                        <StatusBadge status={o.status} label={o.status === 'ACTIVE' ? 'فعال' : 'تعلیق'} />
                      </TableCell>
                      <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{formatDateFa(o.createdAt)}</TableCell>
                      {isSuperadmin ? (
                        <TableCell>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => toggleStatus(o)}
                            className={
                              o.status === 'ACTIVE'
                                ? 'text-rose-600 hover:bg-rose-500/10 dark:text-rose-400'
                                : 'text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400'
                            }
                          >
                            {o.status === 'ACTIVE' ? 'تعلیق' : 'فعال‌سازی'}
                          </Button>
                        </TableCell>
                      ) : null}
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
