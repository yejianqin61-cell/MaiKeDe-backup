import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  buildOrderMerchantMetadata,
  stampSelfMerchantMetadata,
} from "../lib/merchant-ownership"

export default async function backfill_self_merchant({
  container,
}: {
  container: MedusaContainer
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const productService = container.resolve(Modules.PRODUCT)
  const orderService = container.resolve(Modules.ORDER)

  const { data: products } = await query.graph({
    entity: "product",
    fields: ["id", "metadata"],
  })

  const productsById = new Map<string, { id: string; metadata: Record<string, unknown> }>()
  let updatedProducts = 0
  for (const prod of Array.isArray(products) ? products : []) {
    if (!prod || typeof prod.id !== "string") continue
    const stamped = stampSelfMerchantMetadata(prod.metadata as Record<string, unknown> | null)
    productsById.set(prod.id, { id: prod.id, metadata: stamped.metadata })
    if (stamped.changed) {
      await productService.updateProducts(prod.id, { metadata: stamped.metadata })
      updatedProducts++
    }
  }

  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "metadata", "items.id", "items.product_id", "items.quantity"],
  })

  let updatedOrders = 0
  for (const ord of Array.isArray(orders) ? orders : []) {
    if (!ord || typeof ord.id !== "string") continue
    const items = Array.isArray(ord.items) ? ord.items : []
    const stamped = buildOrderMerchantMetadata(
      ord.metadata as Record<string, unknown> | null,
      items,
      productsById
    )
    if (stamped.changed) {
      await orderService.updateOrders(ord.id, { metadata: stamped.metadata })
      updatedOrders++
    }
  }

  logger.info(
    `Self-merchant ownership backfill complete: ${updatedProducts} product(s), ${updatedOrders} order(s) updated.`
  )
}
