import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils"
import {
  CategoryLike,
  evaluatePublication,
} from "../../../../../lib/certification-gate"
import {
  requireSignedInAdminActor,
  sanitizeProductMetadataRecord,
} from "../../../../../lib/operator-roles"
import { withProductAuditLock } from "../../../merchant-workspace/products/[id]/submit-audit/route"

const PRODUCT_ID_PATTERN = /^prod_[A-Za-z0-9_-]{1,128}$/
const ALLOWED_BODY_KEYS = new Set(["action", "note", "publish"])

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function cleanAuditNote(raw: unknown): string | null | "invalid" {
  if (raw === undefined || raw === null || raw === "") return null
  if (typeof raw !== "string") return "invalid"
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(raw)) return "invalid"
  const collapsed = raw.replace(/\s+/g, " ").trim()
  if (!collapsed) return null
  return collapsed.length <= 500 ? collapsed : "invalid"
}

export function validatePlatformAuditDecisionBody(body: unknown):
  | {
      ok: true
      value: { action: "approve" | "reject"; note: string | null; publish: boolean }
    }
  | { ok: false; error: string } {
  if (!isPlainRecord(body)) {
    return { ok: false, error: "Audit decision body must be a plain object" }
  }
  for (const key of Object.keys(body)) {
    if (!ALLOWED_BODY_KEYS.has(key)) {
      return { ok: false, error: `Unsupported audit decision field: ${key}` }
    }
  }
  if (body.action !== "approve" && body.action !== "reject") {
    return { ok: false, error: "action must be approve or reject" }
  }
  const note = cleanAuditNote(body.note)
  if (note === "invalid") {
    return { ok: false, error: "note must be clean text up to 500 characters" }
  }
  if (body.action === "reject" && (!note || note.length < 3)) {
    return {
      ok: false,
      error: "A rejection note of at least 3 characters is required when rejecting a product",
    }
  }
  let publish = false
  if (body.publish !== undefined) {
    if (typeof body.publish !== "boolean") {
      return { ok: false, error: "publish must be a boolean" }
    }
    publish = body.publish
  }
  if (body.action === "reject" && publish) {
    return { ok: false, error: "Cannot publish a rejected product" }
  }
  return {
    ok: true,
    value: {
      action: body.action,
      note,
      publish,
    },
  }
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("Vary", "Authorization, Cookie")

  const actorId = requireSignedInAdminActor(req, "Platform product audit decision")
  const productId = typeof req.params?.id === "string" ? req.params.id.trim() : ""
  if (!PRODUCT_ID_PATTERN.test(productId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid product ID")
  }

  const parsed = validatePlatformAuditDecisionBody(req.body)
  if (!parsed.ok) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error)
  }

  const decision = parsed.value

  const outcome = await withProductAuditLock(productId, async () => {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const productService = req.scope.resolve(Modules.PRODUCT) as {
      updateProducts: (id: string, data: Record<string, unknown>) => Promise<unknown>
    }

    const [{ data: products }, { data: categories }] = await Promise.all([
      query.graph({
        entity: "product",
        fields: ["id", "handle", "title", "status", "metadata", "categories.id"],
        filters: { id: productId },
      }),
      query.graph({
        entity: "product_category",
        fields: ["id", "name", "parent_category_id", "metadata"],
      }),
    ])

    const product = Array.isArray(products) ? products[0] : undefined
    if (!product || typeof product.id !== "string") {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found")
    }

    const categoryList = (Array.isArray(categories) ? categories : []) as CategoryLike[]
    if (decision.action === "approve") {
      const gate = evaluatePublication(
        {
          id: product.id,
          handle: product.handle ?? null,
          status: "published",
          categories: Array.isArray(product.categories) ? product.categories : [],
          metadata: (product.metadata ?? null) as Record<string, unknown> | null,
        },
        categoryList
      )
      if (!gate.ok) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, gate.message)
      }
    }

    const auditedAt = new Date().toISOString()
    const cleanMeta = sanitizeProductMetadataRecord(
      product.metadata as Record<string, unknown> | null | undefined
    )

    const nextAuditStatus = decision.action === "approve" ? "approved" : "rejected"
    const nextMeta: Record<string, unknown> = {
      ...cleanMeta,
      platform_audit_status: nextAuditStatus,
      platform_audited_by: actorId,
      platform_audited_at: auditedAt,
      platform_audit_note: decision.note,
    }

    const nextProductStatus =
      decision.action === "reject"
        ? ProductStatus.DRAFT
        : decision.publish
          ? ProductStatus.PUBLISHED
          : typeof product.status === "string"
            ? product.status
            : ProductStatus.DRAFT

    await productService.updateProducts(product.id, {
      status: nextProductStatus,
      metadata: nextMeta,
    })

    return {
      product_id: product.id,
      audit_status: nextAuditStatus,
      status: nextProductStatus,
      audited_by: actorId,
      audited_at: auditedAt,
      audit_note: decision.note,
    }
  })

  res.json({ audit: outcome })
}
