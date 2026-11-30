'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateTimeFa } from '@/lib/money'
import { SYSTEM_ROLES } from '@/lib/labels'
import { type AuditLogRow } from '@/lib/types'
import { FileClock, Search } from 'lucide-react'
import { EmptyState, Loading, PageHeader } from '../bits'

// لاگ ممیز — فقط خواندنی؛ هر اقدام ادمین و مالی اینجا ردپا دارد
export function AuditLogView() {
  const [logs, setLogs] = useState<AuditLogRow[] | null>(null)
  const [q, setQ] = useState('')

  // جستجو با debounce + گارد ترتیب؛ خطا به کاربر اعلام می‌شود نه حالت خالی گمراه‌کننده
  const seqRef = useRef(0)
  useEffect(() => {
    const seq = ++seqRef.current
    const timer = setTimeout(async () => {
      try {
        const data = await api.get<{ logs: AuditLogRow[] }>(`/api/admin/audit?q=${encodeURIComponent(q)}`)
        if (seqRef.current === seq) setLogs(data.logs)
      } catch (e) {
        if (seqRef.current === seq) {
          toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
          setLogs([])
        }
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [q])

  return (
    <div>
      <PageHeader title="لاگ ممیز" description="رکورد تغییرناپذیر همه اقدامات حساس — append-only">
        <div className="relative">
          <Search className="absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="فیلتر بر اقدام (مثلاً wallet.)"
            className="w-64 pe-9"
            dir="ltr"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </PageHeader>

      {logs === null ? (
        <Loading />
      ) : logs.length === 0 ? (
        <EmptyState icon={FileClock} title="رکوردی یافت نشد" description="با انجام اقدامات سامانه، لاگ ممیز پر می‌شود." />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>زمان</TableHead>
                    <TableHead>عامل</TableHead>
                    <TableHead>اقدام</TableHead>
                    <TableHead>موجودیت</TableHead>
                    <TableHead>سازمان</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap text-xs">{formatDateTimeFa(log.createdAt)}</TableCell>
                      <TableCell>
                        {log.actor?.phone ? (
                          <span dir="ltr">
                            {log.actor.phone}
                            {log.actor.systemRole !== 'NONE' ? ` · ${SYSTEM_ROLES[log.actor.systemRole]}` : ''}
                          </span>
                        ) : (
                          'سیستم'
                        )}
                      </TableCell>
                      <TableCell>
                        <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs" dir="ltr">
                          {log.action}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground" dir="ltr">
                        {log.entity}
                        {log.entityId ? `#${log.entityId.slice(-6)}` : ''}
                      </TableCell>
                      <TableCell className="text-xs">{log.org?.name ?? '—'}</TableCell>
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
