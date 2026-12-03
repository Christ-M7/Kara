'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateFa } from '@/lib/money'
import { MEMBER_STATUS, SYSTEM_ROLES } from '@/lib/labels'
import { type AdminUser } from '@/lib/types'
import { Users } from 'lucide-react'
import { EmptyState, Loading, PageHeader, StatusBadge } from '../bits'

const ROLE_OPTIONS = ['NONE', 'SUPERADMIN', 'FINANCE', 'SUPPORT', 'CONTENT', 'AUDITOR']

// نشان نرم نقش سیستمی — ابرادمین گرادیانی برند، مدیران کهربایی، کاربر عادی خاکستری
const ROLE_TONE: Record<string, string> = {
  NONE: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30',
  SUPERADMIN: 'gradient-brand text-white border-transparent',
  FINANCE: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  SUPPORT: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  CONTENT: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  AUDITOR: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
}

// نگاشت وضعیت کاربر به تُن آرورا — فقط لایه نمایش
const STATUS_TONE: Record<string, string> = {
  ACTIVE: 'ACTIVE',
  INVITED: 'PENDING',
  REMOVED: 'CANCELED',
}

// کلاس هدر و ردیف جدول در زبان «آرورا»
const TH = 'bg-muted/50 text-muted-foreground text-xs'
const TR = 'hover:bg-muted/40 transition'

// مدیریت کاربران و نقش‌های سیستمی — فقط ابرادمین
export function AdminUsersView() {
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await api.get<{ users: AdminUser[] }>('/api/admin/users')
      setUsers(data.users)
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      setUsers([])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const changeRole = async (user: AdminUser, systemRole: string) => {
    setSavingId(user.id)
    try {
      await api.patch(`/api/admin/users/${user.id}`, { systemRole })
      toast.success(`نقش ${user.phone} به «${SYSTEM_ROLES[systemRole]}» تغییر کرد`)
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div>
      <div className="aurora" aria-hidden />

      <PageHeader title="کاربران" description="مدیریت نقش‌های سیستمی (RBAC) — ابرادمین، مالی، پشتیبانی، محتوا، ممیز" />

      {users === null ? (
        <Loading />
      ) : users.length === 0 ? (
        <EmptyState icon={Users} title="کاربری یافت نشد" description="کاربران سامانه پس از ثبت‌نام اینجا فهرست می‌شوند." />
      ) : (
        <Card className="animate-fade-up">
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={TH}>شماره</TableHead>
                    <TableHead className={TH}>نام</TableHead>
                    <TableHead className={TH}>نقش سیستمی</TableHead>
                    <TableHead className={TH}>سازمان‌ها</TableHead>
                    <TableHead className={TH}>وضعیت</TableHead>
                    <TableHead className={`hidden md:table-cell ${TH}`}>ثبت‌نام</TableHead>
                    <TableHead className={TH} />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((u) => (
                    <TableRow key={u.id} className={TR}>
                      <TableCell className="font-medium" dir="ltr">
                        {u.phone}
                      </TableCell>
                      <TableCell>{u.name ?? '—'}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className={`${ROLE_TONE[u.systemRole] ?? ROLE_TONE.NONE} font-medium`}>
                            {SYSTEM_ROLES[u.systemRole] ?? u.systemRole}
                          </Badge>
                          <Select value={u.systemRole} onValueChange={(v) => changeRole(u, v)}>
                            <SelectTrigger className="h-8 w-32" aria-label={`نقش ${u.phone}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ROLE_OPTIONS.map((r) => (
                                <SelectItem key={r} value={r}>
                                  {SYSTEM_ROLES[r]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </TableCell>
                      <TableCell>{u._count.memberships.toLocaleString('fa-IR')}</TableCell>
                      <TableCell>
                        <StatusBadge status={STATUS_TONE[u.status] ?? u.status} label={MEMBER_STATUS[u.status] ?? u.status} />
                      </TableCell>
                      <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{formatDateFa(u.createdAt)}</TableCell>
                      <TableCell>
                        {savingId === u.id ? <span className="text-xs text-muted-foreground">در حال ذخیره...</span> : null}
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
