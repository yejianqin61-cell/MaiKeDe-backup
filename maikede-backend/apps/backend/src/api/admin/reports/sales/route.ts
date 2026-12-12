import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { DEFAULT_SELF_MERCHANT } from "../../../../lib/merchant-ownership"
import {
  requireSignedInAdminActor,
  resolveOperatorCapabilities,
} from "../../../../lib/operator-roles"
import {
  SalesReportAfterSalesInput,
  SalesReportOrderInput,
  SalesReportRefundIntentInput,
  compileSalesReport,
  parseSalesReportQuery,
} from "../../../../lib/sales-report"
import { AFTER_SALES_MODULE } from "../../../../modules/after-sales"
import type AfterSalesModuleService from "../../../../modules/after-sales/service"
import { REFUND_SAFETY_MODULE } from "../../../../modules/refund-safety"
import type RefundSafetyModuleService from "../../../../modules/refund-safety/service"

const REPORT_ORDER_FIELDS = [
  "id",
  "status",
  "canceled_at",
  "created_at",
  "currency_code",
  "metadata",
  "items.id",
  "items.product_id",
  "items.quantity",
  "payment_collections.payments.id",
  "payment_collections.payments.canceled_at",
  "payment_collections.payments.captures.id",
  "payment_collections.payments.captures.amount",
  "payment_collections.payments.captures.raw_amount",
  "payment_collections.payments.refunds.id",
  "payment_collections.payments.refunds.status",
  "payment_collections.payments.refunds.amount",
  "payment_collections.payments.refunds.raw_amount",
]

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("Vary", "Authorization, Cookie")

  const actorId = requireSignedInAdminActor(req, "Sales report read")
  const capabilities = resolveOperatorCapabilities(actorId)
  if (capabilities.report_scope === "none" || !capabilities.surfaces.sales_reports.read) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Sales report read permission is required")
  }

  const parsed = parseSalesReportQuery(req.query)
  if (!parsed.ok) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error)
  }

  const effectiveQuery = { ...parsed.value }
  if (capabilities.report_scope === "merchant") {
    if (
      effectiveQuery.merchant_id !== null &&
      effectiveQuery.merchant_id !== DEFAULT_SELF_MERCHANT.merchant_id
    ) {
      throw new MedusaError(
        MedusaError.Types.FORBIDDEN,
        `Merchant-scoped operators can only inspect ${DEFAULT_SELF_MERCHANT.merchant_id} sales reports`
      )
    }
    effectiveQuery.merchant_id = DEFAULT_SELF_MERCHANT.merchant_id
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const refundSafety = req.scope.resolve<RefundSafetyModuleService>(REFUND_SAFETY_MODULE)
  const afterSalesService = req.scope.resolve<AfterSalesModuleService>(AFTER_SALES_MODULE)

  const [{ data: orders }, { data: products }, refundIntents, afterSalesRows] = await Promise.all([
    query.graph({
      entity: "order",
      fields: REPORT_ORDER_FIELDS,
    }),
    query.graph({
      entity: "product",
      fields: ["id", "metadata"],
    }),
    refundSafety.listRefundIntents({ status: "succeeded" }, { take: 5000 }),
    afterSalesService.listAfterSalesRequests({ status: "completed" }, { take: 5000 }),
  ])

  const productsById = new Map<string, { id?: string; metadata?: Record<string, unknown> | null }>()
  for (const prod of Array.isArray(products) ? products : []) {
    if (prod && typeof prod.id === "string") {
      productsById.set(prod.id, prod)
    }
  }

  const report = compileSalesReport({
    orders: (Array.isArray(orders) ? orders : []) as SalesReportOrderInput[],
    refundIntents: (Array.isArray(refundIntents)
      ? refundIntents
      : []) as SalesReportRefundIntentInput[],
    afterSales: (Array.isArray(afterSalesRows)
      ? afterSalesRows
      : []) as SalesReportAfterSalesInput[],
    productsById,
    query: effectiveQuery,
    rawFrom: parsed.rawFrom,
    rawTo: parsed.rawTo,
  })

  res.json({
    report_scope: capabilities.report_scope,
    report,
  })
}
