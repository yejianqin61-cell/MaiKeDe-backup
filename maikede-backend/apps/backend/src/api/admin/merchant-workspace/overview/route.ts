import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  CategoryLike,
  evaluatePublication,
} from "../../../../lib/certification-gate"
import {
  DEFAULT_SELF_MERCHANT,
  deriveOrderMerchantOwnership,
  resolveProductMerchant,
} from "../../../../lib/merchant-ownership"
import { readProductAuditStatus } from "../../../../lib/operator-roles"
import { parseReportMajorDecimalToMinor } from "../../../../lib/sales-report"
import { AFTER_SALES_MODULE } from "../../../../modules/after-sales"
import type AfterSalesModuleService from "../../../../modules/after-sales/service"
import { INQUIRY_MODULE } from "../../../../modules/inquiry"
import type InquiryModuleService from "../../../../modules/inquiry/service"
import { REVIEW_MODULE } from "../../../../modules/review"
import type ReviewModuleService from "../../../../modules/review/service"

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
    if (key !== "low_stock_threshold") {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unsupported query parameter: ${key}`)
    }
  }

  let lowStockThreshold = 10
  if (q.low_stock_threshold !== undefined && q.low_stock_threshold !== "") {
    if (
      typeof q.low_stock_threshold !== "string" ||
      !/^(?:0|[1-9]\d{0,3})$/.test(q.low_stock_threshold.trim())
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "low_stock_threshold must be an integer between 0 and 1000"
      )
    }
    const parsedThreshold = Number(q.low_stock_threshold.trim())
    if (parsedThreshold > 1000) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "low_stock_threshold must be an integer between 0 and 1000"
      )
    }
    lowStockThreshold = parsedThreshold
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const inquiryService = req.scope.resolve<InquiryModuleService>(INQUIRY_MODULE)
  const reviewService = req.scope.resolve<ReviewModuleService>(REVIEW_MODULE)
  const afterSalesService = req.scope.resolve<AfterSalesModuleService>(AFTER_SALES_MODULE)

  const [
    { data: products },
    { data: categories },
    { data: inventoryItems },
    { data: orders },
    [, pendingInquiriesCount],
    [, pendingQuestionsCount],
    [openAfterSalesRows],
  ] = await Promise.all([
    query.graph({
      entity: "product",
      fields: [
        "id",
        "handle",
        "title",
        "status",
        "metadata",
        "categories.id",
      ],
    }),
    query.graph({
      entity: "product_category",
      fields: ["id", "name", "parent_category_id", "metadata"],
    }),
    query.graph({
      entity: "inventory_item",
      fields: [
        "id",
        "sku",
        "title",
        "location_levels.location_id",
        "location_levels.stocked_quantity",
        "location_levels.reserved_quantity",
      ],
    }),
    query.graph({
      entity: "order",
      fields: [
        "id",
        "status",
        "canceled_at",
        "metadata",
        "items.id",
        "items.product_id",
        "items.quantity",
        "fulfillments.id",
        "fulfillments.canceled_at",
        "payment_collections.payments.canceled_at",
        "payment_collections.payments.captures.amount",
        "payment_collections.payments.captures.raw_amount",
      ],
    }),
    inquiryService.listAndCountInquiries({ status: "submitted" }, { take: 1 }),
    reviewService.listAndCountProductQuestions({ status: "pending" }, { take: 1 }),
    afterSalesService.listAndCountAfterSalesRequests(
      { status: ["requested", "approved", "received_restocked"] },
      { take: 100 }
    ),
  ])

  const categoryList = (Array.isArray(categories) ? categories : []) as CategoryLike[]
  const productsById = new Map<string, { id?: string; metadata?: Record<string, unknown> | null }>()

  let publishedCount = 0
  let draftCount = 0
  let pendingAuditCount = 0
  let rejectedAuditCount = 0
  let certificationBlockedCount = 0

  const merchantCatalogProducts: Array<{
    id: string
    handle: string | null
    title: string | null
    status: string
    audit_status: string
    certification_ok: boolean
    certification_missing_fields: string[]
  }> = []

  for (const rawProduct of Array.isArray(products) ? products : []) {
    if (!rawProduct || typeof rawProduct.id !== "string") continue
    productsById.set(rawProduct.id, rawProduct)
    const merchant = resolveProductMerchant(rawProduct)
    if (merchant.merchant_id !== DEFAULT_SELF_MERCHANT.merchant_id) continue

    const status = typeof rawProduct.status === "string" ? rawProduct.status : "draft"
    if (status === "published") publishedCount += 1
    else draftCount += 1

    const auditStatus = readProductAuditStatus(
      rawProduct.metadata as Record<string, unknown> | null | undefined
    )
    if (auditStatus === "pending") pendingAuditCount += 1
    if (auditStatus === "rejected") rejectedAuditCount += 1

    const gate = evaluatePublication(
      {
        id: rawProduct.id,
        handle: rawProduct.handle ?? null,
        status: "published",
        categories: Array.isArray(rawProduct.categories) ? rawProduct.categories : [],
        metadata: (rawProduct.metadata ?? null) as Record<string, unknown> | null,
      },
      categoryList
    )
    if (!gate.ok) {
      certificationBlockedCount += 1
    }

    if (merchantCatalogProducts.length < 50) {
      const missingFields = [
        ...new Set(gate.violations.flatMap((v) => v.missing_fields)),
      ]
      merchantCatalogProducts.push({
        id: rawProduct.id,
        handle: typeof rawProduct.handle === "string" ? rawProduct.handle : null,
        title: typeof rawProduct.title === "string" ? rawProduct.title : null,
        status,
        audit_status: auditStatus,
        certification_ok: gate.ok,
        certification_missing_fields: missingFields,
      })
    }
  }

  const lowStockAlerts: Array<{
    inventory_item_id: string
    sku: string | null
    title: string | null
    location_id: string | null
    stocked_quantity: number
    reserved_quantity: number
    available_quantity: number
  }> = []

  for (const inv of Array.isArray(inventoryItems) ? inventoryItems : []) {
    if (!inv || typeof inv.id !== "string") continue
    const levels = Array.isArray(inv.location_levels) ? inv.location_levels : []
    for (const lvl of levels) {
      if (!lvl) continue
      const stocked = typeof lvl.stocked_quantity === "number" && Number.isFinite(lvl.stocked_quantity)
        ? Math.trunc(lvl.stocked_quantity)
        : 0
      const reserved = typeof lvl.reserved_quantity === "number" && Number.isFinite(lvl.reserved_quantity)
        ? Math.trunc(lvl.reserved_quantity)
        : 0
      const available = stocked - reserved
      if (available <= lowStockThreshold) {
        lowStockAlerts.push({
          inventory_item_id: inv.id,
          sku: typeof inv.sku === "string" ? inv.sku : null,
          title: typeof inv.title === "string" ? inv.title : null,
          location_id: typeof lvl.location_id === "string" ? lvl.location_id : null,
          stocked_quantity: stocked,
          reserved_quantity: reserved,
          available_quantity: available,
        })
      }
    }
  }

  lowStockAlerts.sort(
    (a, b) =>
      a.available_quantity - b.available_quantity ||
      a.inventory_item_id.localeCompare(b.inventory_item_id)
  )

  let awaitingFulfillmentOrdersCount = 0
  for (const order of Array.isArray(orders) ? orders : []) {
    if (!order || typeof order.id !== "string") continue
    if (order.status === "canceled" || order.canceled_at) continue
    const items = (Array.isArray(order.items) ? order.items : []).filter(
      (item: any) => item && typeof item.id === "string" && item.id.trim()
    )
    if (items.length > 0) {
      const derived = deriveOrderMerchantOwnership(items, productsById)
      const includesSelfMerchant = derived.split_ready_groups.some(
        (group) => group.merchant_id === DEFAULT_SELF_MERCHANT.merchant_id
      )
      if (!includesSelfMerchant) continue
    } else {
      const explicitMerchantId =
        isPlainRecord(order.metadata) && typeof order.metadata.merchant_id === "string"
          ? order.metadata.merchant_id.trim()
          : ""
      if (explicitMerchantId && explicitMerchantId !== DEFAULT_SELF_MERCHANT.merchant_id) {
        continue
      }
    }

    let capturedMinor = 0n
    for (const col of Array.isArray(order.payment_collections) ? order.payment_collections : []) {
      for (const pay of Array.isArray(col?.payments) ? col.payments : []) {
        if (!pay || pay.canceled_at) continue
        for (const cap of Array.isArray(pay.captures) ? pay.captures : []) {
          capturedMinor += parseReportMajorDecimalToMinor(cap?.raw_amount?.value ?? cap?.amount)
        }
      }
    }
    if (capturedMinor <= 0n) continue

    const activeFulfillments = (Array.isArray(order.fulfillments) ? order.fulfillments : []).filter(
      (f: any) => f && !f.canceled_at
    )
    if (activeFulfillments.length === 0) {
      awaitingFulfillmentOrdersCount += 1
    }
  }

  res.json({
    merchant: DEFAULT_SELF_MERCHANT,
    low_stock_threshold: lowStockThreshold,
    catalog: {
      published_count: publishedCount,
      draft_count: draftCount,
      pending_audit_count: pendingAuditCount,
      rejected_audit_count: rejectedAuditCount,
      certification_blocked_count: certificationBlockedCount,
      products: merchantCatalogProducts,
    },
    queues: {
      pending_inquiries_count: pendingInquiriesCount,
      pending_questions_count: pendingQuestionsCount,
      open_after_sales_count: Array.isArray(openAfterSalesRows) ? openAfterSalesRows.length : 0,
      awaiting_fulfillment_orders_count: awaitingFulfillmentOrdersCount,
    },
    low_stock_alerts: lowStockAlerts.slice(0, 50),
  })
}
