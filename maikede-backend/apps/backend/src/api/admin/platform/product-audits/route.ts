import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  CategoryLike,
  evaluatePublication,
} from "../../../../lib/certification-gate"
import { resolveProductMerchant } from "../../../../lib/merchant-ownership"
import {
  PRODUCT_AUDIT_STATUSES,
  ProductAuditStatus,
  readProductAuditStatus,
} from "../../../../lib/operator-roles"

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("Vary", "Authorization, Cookie")

  const rawQuery = req.query
  if (rawQuery !== undefined && rawQuery !== null && !isPlainRecord(rawQuery)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Query parameters must be a plain object")
  }
  const q = (rawQuery ?? {}) as Record<string, unknown>
  for (const key of Object.keys(q)) {
    if (key !== "audit_status") {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unsupported query parameter: ${key}`)
    }
  }

  let statusFilter: ProductAuditStatus | "all" = "all"
  if (q.audit_status !== undefined && q.audit_status !== "") {
    if (
      typeof q.audit_status !== "string" ||
      (q.audit_status !== "all" &&
        !(PRODUCT_AUDIT_STATUSES as readonly string[]).includes(q.audit_status))
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "audit_status must be all, unsubmitted, pending, approved, or rejected"
      )
    }
    statusFilter = q.audit_status as ProductAuditStatus | "all"
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: products }, { data: categories }] = await Promise.all([
    query.graph({
      entity: "product",
      fields: ["id", "handle", "title", "status", "metadata", "categories.id"],
    }),
    query.graph({
      entity: "product_category",
      fields: ["id", "name", "parent_category_id", "metadata"],
    }),
  ])

  const categoryList = (Array.isArray(categories) ? categories : []) as CategoryLike[]
  const audits: Array<{
    product_id: string
    handle: string | null
    title: string | null
    status: string
    merchant_id: string
    merchant_code: string
    audit_status: ProductAuditStatus
    audited_by: string | null
    audited_at: string | null
    audit_note: string | null
    submitted_at: string | null
    certification_ok: boolean
    certification_missing_fields: string[]
    certification_message: string
  }> = []

  for (const prod of Array.isArray(products) ? products : []) {
    if (!prod || typeof prod.id !== "string") continue
    const meta = (prod.metadata ?? null) as Record<string, unknown> | null
    const auditStatus = readProductAuditStatus(meta)
    if (statusFilter !== "all" && auditStatus !== statusFilter) continue

    const merchant = resolveProductMerchant(prod)
    const gate = evaluatePublication(
      {
        id: prod.id,
        handle: prod.handle ?? null,
        status: "published",
        categories: Array.isArray(prod.categories) ? prod.categories : [],
        metadata: meta,
      },
      categoryList
    )
    const missingFields = [...new Set(gate.violations.flatMap((v) => v.missing_fields))]

    audits.push({
      product_id: prod.id,
      handle: typeof prod.handle === "string" ? prod.handle : null,
      title: typeof prod.title === "string" ? prod.title : null,
      status: typeof prod.status === "string" ? prod.status : "draft",
      merchant_id: merchant.merchant_id,
      merchant_code: merchant.merchant_code,
      audit_status: auditStatus,
      audited_by: typeof meta?.platform_audited_by === "string" ? meta.platform_audited_by : null,
      audited_at: typeof meta?.platform_audited_at === "string" ? meta.platform_audited_at : null,
      audit_note: typeof meta?.platform_audit_note === "string" ? meta.platform_audit_note : null,
      submitted_at:
        typeof meta?.platform_audit_submitted_at === "string"
          ? meta.platform_audit_submitted_at
          : null,
      certification_ok: gate.ok,
      certification_missing_fields: missingFields,
      certification_message: gate.message,
    })
  }

  audits.sort((a, b) => {
    const orderRank: Record<ProductAuditStatus, number> = {
      pending: 0,
      rejected: 1,
      unsubmitted: 2,
      approved: 3,
    }
    return (
      orderRank[a.audit_status] - orderRank[b.audit_status] ||
      a.product_id.localeCompare(b.product_id)
    )
  })

  res.json({
    audits: audits.slice(0, 100),
    count: audits.length,
  })
}
