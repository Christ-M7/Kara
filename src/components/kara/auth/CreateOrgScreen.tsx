'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, ApiClientError } from '@/lib/client/api'
import { Building2 } from 'lucide-react'

// گام ساخت سازمان برای کاربر تازه‌وارد — پلن رایگان خودکار فعال می‌شود
export function CreateOrgScreen({ onDone }: { onDone: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(false)
  const loadingRef = useRef(false)

  const createOrg = async () => {
    if (loadingRef.current) return // گارد دوارس — Enter و دکمه همزمان
    loadingRef.current = true
    setLoading(true)
    try {
      await api.post('/api/auth/org', { name })
      toast.success('سازمان شما با پلن رایگان ایجاد شد')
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
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && name.trim().length >= 2 && !loadingRef.current) createOrg()
                }}
              />
            </div>
            <Button className="w-full" onClick={createOrg} disabled={loading || name.trim().length < 2}>
              {loading ? 'در حال ایجاد...' : 'ایجاد سازمان و ورود به داشبورد'}
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
