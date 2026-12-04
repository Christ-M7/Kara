import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { assertCanAddCatalogItem } from '@/lib/entitlements'
import { logAudit } from '@/lib/audit'

/*
  کاتالوگ خدمات سازمان (دلتا ۴.۰-۲) — اقلام پرکاربرد برای سرعت ساخت فاکتور.
  سقف قلم‌ها در entitlements پلن (maxCatalogItems) اعمال می‌شود.
*/
const CATALOG_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']

export async function GET(req: NextRequest) {
  return handle(async () => {
    const { org } = await requireOrgContext(req)
    const items = await db.catalogItem.findMany({
      where: { orgId: org.id },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    })
    return jsonOk({ items })
  })
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { org, user } = await requireOrgContext(req, ...CATALOG_ROLES)
    const body = await readJson<{ title?: string; unitPrice?: number | string; note?: string }>(req)

    const title = (body.title ?? '').trim()
    if (!title || title.length > 120) {
      throw new ApiError('عنوان قلم الزامی است (حداکثر ۱۲۰ نویسه)', 400, 'BAD_TITLE')
    }
    const unitPrice = Number(body.unitPrice)
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 5e12) {
      throw new ApiError('قیمت واحد نامعتبر است', 400, 'BAD_PRICE')
    }

    const features = await assertCanAddCatalogItem(org.id)

    const item = await db.catalogItem.create({
      data: {
        orgId: org.id,
        title,
        unitPrice: BigInt(unitPrice),
        note: (body.note ?? '').trim().slice(0, 200) || null,
      },
    })

    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'catalog.create',
      entity: 'catalog_item',
      entityId: item.id,
      after: { title, unitPrice, maxCatalogItems: features.maxCatalogItems },
    })

    return jsonOk({ item })
  })
}
