'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/client/api'
import { formatDateFa } from '@/lib/money'
import { MEMBER_STATUS, ORG_ROLES } from '@/lib/labels'
import { type Me, type Member } from '@/lib/types'
import { Trash2, UserPlus, Users } from 'lucide-react'
import { EmptyState, Loading, PageHeader, StatusBadge, SubmitButton } from '../bits'

const INVITE_ROLES = ['ADMIN', 'ACCOUNTANT', 'OPERATOR', 'VIEWER']

// نشان نرم نقش‌های سازمانی — مالک فوشیا، مدیر بنفش، بقیه خاکستری
const ROLE_TONE: Record<string, string> = {
  OWNER: 'bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-400 border-fuchsia-500/30',
  ADMIN: 'bg-violet-500/10 text-violet-700 dark:text-violet-400 border-violet-500/30',
}

// کلاس هدر و ردیف جدول در زبان «آرورا»
const TH = 'bg-muted/50 text-muted-foreground text-xs'
const TR = 'hover:bg-muted/40 transition'

// مدیریت تیم — دعوت با شماره موبایل، تغییر نقش (فقط مالک)، حذف
export function TeamView({ me }: { me: Me }) {
  const [members, setMembers] = useState<Member[] | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [form, setForm] = useState({ phone: '', name: '', role: 'OPERATOR' })
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState<Member | null>(null)

  const isOwner = me.org?.role === 'OWNER'
  const quota = me.org?.subscription?.features.maxUsers ?? null
  const canInvite = isOwner || me.org?.role === 'ADMIN'

  const load = useCallback(async () => {
    try {
      const data = await api.get<{ members: Member[] }>('/api/org/members')
      setMembers(data.members.filter((m) => m.status !== 'REMOVED'))
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
      setMembers([])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const invite = async () => {
    setSaving(true)
    try {
      await api.post('/api/org/members', form)
      toast.success('دعوت ثبت شد؛ عضو جدید پس از ورود با OTP در سازمان شما قرار می‌گیرد')
      setInviteOpen(false)
      setForm({ phone: '', name: '', role: 'OPERATOR' })
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    } finally {
      setSaving(false)
    }
  }

  const changeRole = async (member: Member, role: string) => {
    try {
      await api.patch(`/api/org/members/${member.id}`, { role })
      toast.success('نقش تغییر کرد')
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    }
  }

  const remove = async () => {
    if (!removing) return
    try {
      await api.del(`/api/org/members/${removing.id}`)
      toast.success('عضو حذف شد')
      setRemoving(null)
      await load()
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : 'خطای ارتباط با سرور')
    }
  }

  return (
    <div>
      <div className="aurora" aria-hidden />

      <PageHeader
        title="تیم سازمان"
        description={`سقف کاربران پلن: ${quota === null ? 'نامحدود' : quota.toLocaleString('fa-IR')} — دعوت با شماره موبایل`}
      >
        {canInvite ? (
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus className="me-2 h-4 w-4" />
            دعوت همکار
          </Button>
        ) : null}
      </PageHeader>

      {members === null ? (
        <Loading />
      ) : members.length === 0 ? (
        <EmptyState icon={Users} title="عضوی یافت نشد" description="همکاران خود را با شماره موبایل دعوت کنید." />
      ) : (
        <Card className="animate-fade-up">
          <CardContent className="p-0">
            <div className="max-h-96 overflow-y-auto scroll-slim">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={TH}>نام</TableHead>
                    <TableHead className={TH}>شماره</TableHead>
                    <TableHead className={TH}>نقش</TableHead>
                    <TableHead className={TH}>وضعیت</TableHead>
                    <TableHead className={`hidden md:table-cell ${TH}`}>عضویت از</TableHead>
                    {isOwner ? <TableHead className={`text-start ${TH}`}>عملیات</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((m) => (
                    <TableRow key={m.id} className={TR}>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          {/* آواتار حرف اول — fallback گرادیانی برند */}
                          <Avatar className="h-8 w-8">
                            <AvatarFallback className="gradient-brand text-xs font-bold text-white">
                              {(m.user.name ?? m.user.phone ?? '؟').trim().charAt(0)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="font-medium">{m.user.name ?? '—'}</span>
                        </div>
                      </TableCell>
                      <TableCell dir="ltr">{m.user.phone}</TableCell>
                      <TableCell>
                        {isOwner && m.role !== 'OWNER' ? (
                          <Select value={m.role} onValueChange={(v) => changeRole(m, v)}>
                            <SelectTrigger className="h-8 w-28" aria-label={`نقش ${m.user.phone}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {INVITE_ROLES.map((r) => (
                                <SelectItem key={r} value={r}>
                                  {ORG_ROLES[r]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Badge variant="outline" className={`${ROLE_TONE[m.role] ?? 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30'} font-medium`}>
                            {ORG_ROLES[m.role] ?? m.role}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          status={m.user.status === 'INVITED' ? 'PENDING' : 'ACTIVE'}
                          label={MEMBER_STATUS[m.user.status] ?? m.user.status}
                        />
                      </TableCell>
                      <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{formatDateFa(m.createdAt)}</TableCell>
                      {isOwner ? (
                        <TableCell>
                          {m.role !== 'OWNER' ? (
                            <Button variant="ghost" size="icon" onClick={() => setRemoving(m)} aria-label={`حذف ${m.user.phone}`}>
                              <Trash2 className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                            </Button>
                          ) : null}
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

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>دعوت همکار</DialogTitle>
            <DialogDescription>
              اگر شماره در سامانه نباشد، کاربر «دعوت‌شده» ساخته می‌شود و با اولین ورود به سازمان اضافه می‌گردد.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="invPhone">شماره موبایل</Label>
              <Input
                id="invPhone"
                dir="ltr"
                inputMode="numeric"
                placeholder="09xxxxxxxxx"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invName">نام (اختیاری)</Label>
              <Input id="invName" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>نقش</Label>
              <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}>
                <SelectTrigger aria-label="انتخاب نقش">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INVITE_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ORG_ROLES[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteOpen(false)}>
              انصراف
            </Button>
            <SubmitButton onClick={invite} loading={saving}>
              ثبت دعوت
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>حذف عضو</DialogTitle>
            <DialogDescription>
              «{removing?.user.name ?? removing?.user.phone}» از سازمان حذف می‌شود؛ داده‌های او باقی می‌ماند.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              انصراف
            </Button>
            <Button variant="destructive" onClick={remove}>
              حذف عضو
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
