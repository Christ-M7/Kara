'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, ApiClientError } from '@/lib/client/api'
import { Building2, Gift } from 'lucide-react'

// گام ساخت سازمان برای کاربر تازه‌وارد — پلن رایگان خودکار فعال می‌شود
// فیلد اختیاری کد معرف: پس از تایید موتور ضدتقلب، ارجاع ثبت می‌شود
export function CreateOrgScreen({ onDone }: { onDone: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [refCode, setRefCode] = useState('')
  const [loading, setLoading] = useState(false)
  const loadingRef = useRef(false)

  const createOrg = async () => {
    if (loadingRef.current) return // گارد دوارس — Enter و دکمه همزمان
    loadingRef.current = true
    setLoading(true)
    try {
      const result = await api.post<{ orgId: string; referral: { attributed: boolean; reason?: string } | null }>(
        '/api/auth/org',
        { name, ref: refCode.trim() || undefined },
      )
      if (result.referral && !result.referral.attributed) {
        // ثبت‌نام موفق اما ارجاع ردشده — فقط اطلاع‌رسانی می‌شود
        toast.message('سازمان ساخته شد', { description: result.referral.reason })
      } else {
        toast.success('سازمان شما با پلن رایگان ایجاد شد')
      }
      await onDone()
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : 'خطای ارتباط با سرور')
    } finally {
      loadingRef.current = false
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-muted/40">
      <main className="flex-1 flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              ساخت سازمان شما
            </CardTitle>
            <CardDescription>
              سازمان شما با پلن رایگان (۱ کاربر، ۲۰ فاکتور در ماه، بدون مؤدیان) فعال می‌شود و هر زمان ارتقا دهید.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="orgName">نام سازمان</Label>
              <Input
                id="orgName"
                placeholder="مثلاً فروشگاه نمونه پارس"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="refCode" className="flex items-center gap-1.5">
                <Gift className="h-3.5 w-3.5" />
                کد معرف (اختیاری)
              </Label>
              <Input
                id="refCode"
                dir="ltr"
                placeholder="ABCD2345"
                className="font-mono uppercase tracking-widest"
                value={refCode}
                onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && name.trim().length >= 2 && !loadingRef.current) createOrg()
                }}
              />
              <p className="text-xs text-muted-foreground">اگر کد معرف دارید وارد کنید؛ پورسانت معرف فقط از اولین شارژ اشتراک پولی شما محاسبه می‌شود.</p>
            </div>
            <Button
              className="w-full"
              onClick={createOrg}
              disabled={loading || name.trim().length < 2}
            >
              {loading ? 'در حال ایجاد...' : 'ایجاد سازمان و ورود به داشبورد'}
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
