import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { cancelOrderWorkflow } from "@medusajs/medusa/core-flows"
import {
  OrderCandidateForTimeout,
  parseUnpaidTimeoutMinutes,
  runUnpaidOrderTimeoutSweep,
} from "../lib/unpaid-order-timeout"

const TIMEOUT_QUERY_FIELDS = [
  "id",
  "status",
  "canceled_at",
  "payment_status",
  "created_at",
  "payment_collections.id",
  "payment_collections.status",
  "payment_collections.payments.id",
  "payment_collections.payments.captured_at",
  "payment_collections.payments.canceled_at",
  "payment_collections.payments.authorized_amount",
  "payment_collections.payments.raw_authorized_amount",
  "payment_collections.payments.captures.id",
  "fulfillments.id",
  "fulfillments.canceled_at",
]

export default async function cancelUnpaidOrdersJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const timeoutMinutes = parseUnpaidTimeoutMinutes(process.env.UNPAID_ORDER_TIMEOUT_MINUTES)

  try {
    const summary = await runUnpaidOrderTimeoutSweep({
      now: new Date(),
      timeoutMinutes,
      async listPendingOrders() {
        const { data } = await query.graph({
          entity: "order",
          fields: TIMEOUT_QUERY_FIELDS,
          filters: { status: ["pending"] },
        })
        return Array.isArray(data) ? (data as OrderCandidateForTimeout[]) : []
      },
      async refetchOrderById(orderId: string) {
        const { data } = await query.graph({
          entity: "order",
          fields: TIMEOUT_QUERY_FIELDS,
          filters: { id: orderId },
        })
        return Array.isArray(data) && data.length === 1
          ? (data[0] as OrderCandidateForTimeout)
          : null
      },
      async cancelOrder(orderId: string) {
        await cancelOrderWorkflow(container).run({
          input: { order_id: orderId },
        })
      },
      onCancelError(orderId: string, error: unknown) {
        const msg = error instanceof Error ? error.message : String(error)
        logger.error(`Unpaid timeout cancellation failed for ${orderId}: ${msg}`)
      },
    })

    if (summary.canceledIds.length > 0) {
      logger.info(
        `Canceled ${summary.canceledIds.length} unpaid timeout order(s) older than ${timeoutMinutes}m.`
      )
    }
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error)
    logger.error(`Unpaid order timeout sweep error: ${msg}`)
  }
}

export const config = {
  name: "cancel-unpaid-orders",
  schedule: "*/15 * * * *",
}
