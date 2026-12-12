import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  readCompatibleCustomerProfile,
  serializeCustomerProfilesToCsv,
} from "../../../../../lib/customer-tags"

const TAG_FILTER_RE = /^[a-z0-9][a-z0-9:_-]{1,63}$/

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  const rawQuery = req.query
  if (rawQuery !== undefined && rawQuery !== null && (typeof rawQuery !== "object" || Array.isArray(rawQuery))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid query parameters")
  }
  const q = (rawQuery ?? {}) as Record<string, unknown>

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
    fields: ["id", "email", "first_name", "last_name", "phone", "metadata"],
  })

  const rows = (Array.isArray(customers) ? customers : [])
    .filter((row): row is NonNullable<typeof row> => Boolean(row && typeof row.id === "string"))
    .map((row) => {
      const profile = readCompatibleCustomerProfile(row as never)
      return {
        id: String(row.id),
        email: typeof row.email === "string" ? row.email : "",
        first_name: row.first_name ?? null,
        last_name: row.last_name ?? null,
        account_type: profile.account_type,
        company_name: profile.company_name,
        sales_domain: profile.sales_domain,
        purchase_purpose: profile.purchase_purpose,
        country_code: profile.country_code,
        tags: profile.tags,
        privacy_consent_at: profile.privacy_consent_at,
      }
    })
    .filter((row) => (tagFilter ? row.tags.includes(tagFilter) : true))
    .sort((a, b) => a.id.localeCompare(b.id))

  const csv = serializeCustomerProfilesToCsv(rows)
  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="customer-profiles${tagFilter ? `-${tagFilter.replace(/:/g, "_")}` : ""}.csv"`
  )
  res.status(200).send(csv)
}
