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
import { Search } from 'lucide-react'
import { Loading, PageHeader, StatusBadge } from '../bits'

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
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">سازمانی ثبت نشده است.</CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>نام</TableHead>
                    <TableHead>مالک</TableHead>
                    <TableHead>اعضا</TableHead>
                    <TableHead>فاکتورها</TableHead>
                    <TableHead>پلن</TableHead>
                    <TableHead>موجودی</TableHead>
                    <TableHead>وضعیت</TableHead>
                    <TableHead className="hidden md:table-cell">ایجاد</TableHead>
                    {isSuperadmin ? <TableHead>اقدام</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orgs.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell className="font-medium">{o.name}</TableCell>
                      <TableCell dir="ltr">{o.members[0]?.user.phone ?? '—'}</TableCell>
                      <TableCell>{(o.memberCount ?? o._count.members).toLocaleString('fa-IR')}</TableCell>
                      <TableCell>{o._count.invoices.toLocaleString('fa-IR')}</TableCell>
                      <TableCell>{o.subscriptions[0]?.planVersion.plan.name ?? '—'}</TableCell>
                      <TableCell>{formatToman(o.wallet?.balance ?? 0)}</TableCell>
                      <TableCell>
                        <StatusBadge status={o.status} label={o.status === 'ACTIVE' ? 'فعال' : 'تعلیق'} />
                      </TableCell>
                      <TableCell className="hidden md:table-cell">{formatDateFa(o.createdAt)}</TableCell>
                      {isSuperadmin ? (
                        <TableCell>
                          <Button variant="outline" size="sm" onClick={() => toggleStatus(o)}>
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
