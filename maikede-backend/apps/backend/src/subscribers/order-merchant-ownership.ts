import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { buildOrderMerchantMetadata } from "../lib/merchant-ownership"

export default async function orderMerchantOwnershipSubscriber({
  event,
  container,
}: SubscriberArgs<{ id?: string }>) {
  const orderId = event?.data?.id
  if (typeof orderId !== "string" || !/^order_[A-Za-z0-9_-]{1,128}$/.test(orderId)) {
    return
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const orderService = container.resolve(Modules.ORDER)

  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "metadata", "items.id", "items.product_id", "items.quantity"],
    filters: { id: orderId },
  })
  const order = Array.isArray(orders) ? orders[0] : undefined
  if (!order || typeof order.id !== "string") return

  const items = Array.isArray(order.items) ? order.items : []
  const productIds = [
    ...new Set(
      items
        .map((it) => it?.product_id)
        .filter((pid): pid is string => typeof pid === "string" && pid.length > 0)
    ),
  ]

  const productsById = new Map<string, { id?: string; metadata?: Record<string, unknown> | null }>()
  if (productIds.length > 0) {
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id", "metadata"],
      filters: { id: productIds },
    })
    for (const prod of Array.isArray(products) ? products : []) {
      if (prod && typeof prod.id === "string") {
        productsById.set(prod.id, prod)
      }
    }
  }

  const stamped = buildOrderMerchantMetadata(
    order.metadata as Record<string, unknown> | null,
    items,
    productsById
  )
  if (stamped.changed) {
    await orderService.updateOrders(order.id, { metadata: stamped.metadata })
  }
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
