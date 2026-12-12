import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { requestCustomerId } from "../../../../auth/customer-author"
import { buildOrderTrackingSummary } from "../../../../../lib/order-tracking"

const activeConfirmations = new Set<string>()

const CONFIRM_DELIVERY_FIELDS = [
  "id",
  "customer_id",
  "status",
  "canceled_at",
  "created_at",
  "payment_status",
  "metadata",
  "payment_collections.status",
  "payment_collections.payments.captured_at",
  "payment_collections.payments.canceled_at",
  "payment_collections.payments.captures.id",
  "payment_collections.payments.captures.created_at",
  "fulfillments.id",
  "fulfillments.shipped_at",
  "fulfillments.delivered_at",
  "fulfillments.canceled_at",
  "fulfillments.data",
  "fulfillments.metadata",
  "fulfillments.labels.tracking_number",
  "fulfillments.labels.tracking_url",
]

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const orderId = req.params.id
  if (typeof orderId !== "string" || !/^order_[A-Za-z0-9_-]{1,128}$/.test(orderId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid order identifier")
  }
  const body = req.body
  if (body !== undefined && body !== null) {
    if (typeof body !== "object" || Array.isArray(body) || Object.keys(body).length > 0) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Unexpected confirm-delivery payload")
    }
  }
  const customerId = requestCustomerId(req)

  if (activeConfirmations.has(orderId)) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "Delivery confirmation is already in progress")
  }
  activeConfirmations.add(orderId)
  try {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "order",
      fields: CONFIRM_DELIVERY_FIELDS,
      filters: { id: orderId },
    })
    const order = Array.isArray(data) ? data[0] : undefined
    if (!order || order.customer_id !== customerId) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")
    }

    const summary = buildOrderTrackingSummary(order as never)
    if (summary.customer_receipt_at) {
      res.status(200).json({ tracking: summary })
      return
    }
    if (!summary.can_confirm_delivery) {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "Order must be shipped and active before confirming delivery"
      )
    }

    const receiptAt = new Date().toISOString()
    const baseMeta =
      order.metadata && typeof order.metadata === "object" && !Array.isArray(order.metadata)
        ? { ...(order.metadata as Record<string, unknown>) }
        : {}
    const updatedMeta = {
      ...baseMeta,
      customer_receipt_at: receiptAt,
      customer_receipt_by: customerId,
    }
    const orderService = req.scope.resolve(Modules.ORDER)
    await orderService.updateOrders(orderId, {
      status: "completed",
      metadata: updatedMeta,
    } as never)

    const updatedSummary = buildOrderTrackingSummary({
      ...(order as Record<string, unknown>),
      id: orderId,
      status: "completed",
      metadata: updatedMeta,
    } as never)
    res.status(200).json({ tracking: updatedSummary })
  } finally {
    activeConfirmations.delete(orderId)
  }
}
