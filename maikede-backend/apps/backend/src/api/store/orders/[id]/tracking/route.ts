import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { requestCustomerId } from "../../../../auth/customer-author"
import { buildOrderTrackingSummary } from "../../../../../lib/order-tracking"

const ORDER_TRACKING_FIELDS = [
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

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const orderId = req.params.id
  if (typeof orderId !== "string" || !/^order_[A-Za-z0-9_-]{1,128}$/.test(orderId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid order identifier")
  }
  const customerId = requestCustomerId(req)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ORDER_TRACKING_FIELDS,
    filters: { id: orderId },
  })
  const order = Array.isArray(data) ? data[0] : undefined
  if (!order || order.customer_id !== customerId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")
  }
  res.json({ tracking: buildOrderTrackingSummary(order as never) })
}
