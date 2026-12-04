import { type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ApiError, handle, jsonOk, readJson } from '@/lib/api'
import { requireOrgContext } from '@/lib/auth'
import { logAudit } from '@/lib/audit'

/*
  ویرایش/حذف قلم کاتالوگ (دلتا ۴.۰-۲) — ایزوله سازمانی؛ حذف واقعی چون
  اقلام کاتالوگ هیچ رابطه ارجاعی به فاکتورها ندارند (کپی می‌شوند هنگام افزودن).
*/
const CATALOG_ROLES = ['OWNER', 'ADMIN', 'OPERATOR', 'ACCOUNTANT']

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...CATALOG_ROLES)
    const body = await readJson<{ title?: string; unitPrice?: number | string; note?: string }>(req)

    const item = await db.catalogItem.findUnique({ where: { id } })
    if (!item || item.orgId !== org.id) throw new ApiError('قلم کاتالوگ یافت نشد', 404)

    const data: { title?: string; unitPrice?: bigint; note?: string | null } = {}
    if (body.title !== undefined) {
      const title = body.title.trim()
      if (!title || title.length > 120) throw new ApiError('عنوان قلم الزامی است (حداکثر ۱۲۰ نویسه)', 400, 'BAD_TITLE')
      data.title = title
    }
    if (body.unitPrice !== undefined) {
      const unitPrice = Number(body.unitPrice)
      if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 5e12) {
        throw new ApiError('قیمت واحد نامعتبر است', 400, 'BAD_PRICE')
      }
      data.unitPrice = BigInt(unitPrice)
    }
    if (body.note !== undefined) {
      data.note = body.note.trim().slice(0, 200) || null
    }

    const updated = await db.catalogItem.update({ where: { id }, data })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'catalog.update',
      entity: 'catalog_item',
      entityId: id,
      before: { title: item.title, unitPrice: Number(item.unitPrice) },
      after: { title: updated.title, unitPrice: Number(updated.unitPrice) },
    })
    return jsonOk({ item: updated })
  })
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params
    const { org, user } = await requireOrgContext(req, ...CATALOG_ROLES)
    const item = await db.catalogItem.findUnique({ where: { id } })
    if (!item || item.orgId !== org.id) throw new ApiError('قلم کاتالوگ یافت نشد', 404)

    await db.catalogItem.delete({ where: { id } })
    await logAudit({
      actorId: user.id,
      orgId: org.id,
      action: 'catalog.delete',
      entity: 'catalog_item',
      entityId: id,
      before: { title: item.title, unitPrice: Number(item.unitPrice) },
    })
    return jsonOk({ ok: true })
  })
}
