import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { readCompatibleCustomerProfile } from "../../../../lib/customer-tags"

const TAG_FILTER_RE = /^[a-z0-9][a-z0-9:_-]{1,63}$/

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const rawQuery = req.query
  if (rawQuery !== undefined && rawQuery !== null && (typeof rawQuery !== "object" || Array.isArray(rawQuery))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid query parameters")
  }
  const q = (rawQuery ?? {}) as Record<string, unknown>

  let limit = 25
  let offset = 0
  if (q.limit !== undefined) {
    if (typeof q.limit !== "string" || !/^(?:[1-9]\d?)$/.test(q.limit)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid limit")
    }
    limit = Number(q.limit)
    if (limit > 100) throw new MedusaError(MedusaError.Types.INVALID_DATA, "limit max is 100")
  }
  if (q.offset !== undefined) {
    if (typeof q.offset !== "string" || !/^(?:0|[1-9]\d{0,5})$/.test(q.offset)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid offset")
    }
    offset = Number(q.offset)
  }

  let tagFilter: string | null = null
  if (q.tag !== undefined && q.tag !== "") {
    if (typeof q.tag !== "string" || !TAG_FILTER_RE.test(q.tag.trim().toLowerCase())) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid tag filter")
    }
    tagFilter = q.tag.trim().toLowerCase()
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: customers } = await query.graph({
    entity: "customer",
    fields: ["id", "email", "first_name", "last_name", "phone", "metadata", "created_at"],
  })

  const projected = (Array.isArray(customers) ? customers : [])
    .filter((row): row is NonNullable<typeof row> => Boolean(row && typeof row.id === "string"))
    .map((row) => {
      const profile = readCompatibleCustomerProfile(row as never)
      return {
        id: String(row.id),
        email: typeof row.email === "string" ? row.email : "",
        first_name: row.first_name ?? null,
        last_name: row.last_name ?? null,
        created_at: row.created_at ?? null,
        ...profile,
      }
    })
    .filter((row) => (tagFilter ? row.tags.includes(tagFilter) : true))
    .sort((a, b) => a.id.localeCompare(b.id))

  const paged = projected.slice(offset, offset + limit)
  res.json({
    customers: paged,
    count: projected.length,
    limit,
    offset,
  })
}
