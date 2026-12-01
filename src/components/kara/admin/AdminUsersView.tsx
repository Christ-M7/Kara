'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateFa } from '@/lib/money'
import { MEMBER_STATUS, SYSTEM_ROLES } from '@/lib/labels'
import { type AdminUser } from '@/lib/types'
import { Loading, PageHeader } from '../bits'

const ROLE_OPTIONS = ['NONE', 'SUPERADMIN', 'FINANCE', 'SUPPORT', 'CONTENT', 'AUDITOR']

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
      <PageHeader title="کاربران" description="مدیریت نقش‌های سیستمی (RBAC) — ابرادمین، مالی، پشتیبانی، محتوا، ممیز" />

      {users === null ? (
        <Loading />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>شماره</TableHead>
                    <TableHead>نام</TableHead>
                    <TableHead>نقش سیستمی</TableHead>
                    <TableHead>سازمان‌ها</TableHead>
                    <TableHead>وضعیت</TableHead>
                    <TableHead className="hidden md:table-cell">ثبت‌نام</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium" dir="ltr">
                        {u.phone}
                      </TableCell>
                      <TableCell>{u.name ?? '—'}</TableCell>
                      <TableCell>
                        <Select value={u.systemRole} onValueChange={(v) => changeRole(u, v)}>
                          <SelectTrigger className="h-8 w-36" aria-label={`نقش ${u.phone}`}>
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
                      </TableCell>
                      <TableCell>{u._count.memberships.toLocaleString('fa-IR')}</TableCell>
                      <TableCell>{MEMBER_STATUS[u.status] ?? u.status}</TableCell>
                      <TableCell className="hidden md:table-cell">{formatDateFa(u.createdAt)}</TableCell>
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
