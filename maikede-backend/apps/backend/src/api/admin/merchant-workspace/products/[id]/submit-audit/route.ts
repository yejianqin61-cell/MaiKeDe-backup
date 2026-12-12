import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  CategoryLike,
  evaluatePublication,
} from "../../../../../../lib/certification-gate"
import {
  DEFAULT_SELF_MERCHANT,
  resolveProductMerchant,
} from "../../../../../../lib/merchant-ownership"
import {
  readProductAuditStatus,
  requireSignedInAdminActor,
  sanitizeProductMetadataRecord,
} from "../../../../../../lib/operator-roles"

const PRODUCT_ID_PATTERN = /^prod_[A-Za-z0-9_-]{1,128}$/
const activeProductAuditLocks = new Set<string>()

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export async function withProductAuditLock<T>(
  productId: string,
  fn: () => Promise<T>
): Promise<T> {
  while (activeProductAuditLocks.has(productId)) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  activeProductAuditLocks.add(productId)
  try {
    return await fn()
  } finally {
    activeProductAuditLocks.delete(productId)
  }
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("Vary", "Authorization, Cookie")

  const actorId = requireSignedInAdminActor(req, "Merchant product audit submission")
  const productId = typeof req.params?.id === "string" ? req.params.id.trim() : ""
  if (!PRODUCT_ID_PATTERN.test(productId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid product ID")
  }
  if (req.body !== undefined && req.body !== null) {
    if (!isPlainRecord(req.body) || Object.keys(req.body).length > 0) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Submit audit endpoint does not accept body parameters"
      )
    }
  }

  const result = await withProductAuditLock(productId, async () => {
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

    const merchant = resolveProductMerchant(product)
    if (merchant.merchant_id !== DEFAULT_SELF_MERCHANT.merchant_id) {
      throw new MedusaError(
        MedusaError.Types.FORBIDDEN,
        `Merchant workspace can only submit products owned by ${DEFAULT_SELF_MERCHANT.merchant_id}`
      )
    }

    const gate = evaluatePublication(
      {
        id: product.id,
        handle: product.handle ?? null,
        status: "published",
        categories: Array.isArray(product.categories) ? product.categories : [],
        metadata: (product.metadata ?? null) as Record<string, unknown> | null,
      },
      (Array.isArray(categories) ? categories : []) as CategoryLike[]
    )

    if (!gate.ok) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, gate.message)
    }

    const currentAudit = readProductAuditStatus(
      product.metadata as Record<string, unknown> | null | undefined
    )
    if (currentAudit === "pending") {
      return {
        product_id: product.id,
        audit_status: "pending" as const,
        already_pending: true,
      }
    }
    if (currentAudit === "approved") {
      return {
        product_id: product.id,
        audit_status: "approved" as const,
        already_approved: true,
      }
    }

    const submittedAt = new Date().toISOString()
    const cleanMeta = sanitizeProductMetadataRecord(
      product.metadata as Record<string, unknown> | null | undefined
    )
    delete cleanMeta.platform_audited_by
    delete cleanMeta.platform_audited_at
    delete cleanMeta.platform_audit_note
    const nextMeta: Record<string, unknown> = {
      ...cleanMeta,
      merchant_id: DEFAULT_SELF_MERCHANT.merchant_id,
      merchant_code: DEFAULT_SELF_MERCHANT.merchant_code,
      platform_audit_status: "pending",
      platform_audit_submitted_at: submittedAt,
      platform_audit_submitted_by: actorId,
    }

    await productService.updateProducts(product.id, {
      metadata: nextMeta,
    })

    return {
      product_id: product.id,
      audit_status: "pending" as const,
      submitted_at: submittedAt,
      submitted_by: actorId,
      already_pending: false,
    }
  })

  res.json(result)
}
