import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  DEFAULT_SELF_MERCHANT,
  deriveOrderMerchantOwnership,
  resolveProductMerchant,
} from "../../../../lib/merchant-ownership"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const [{ data: products }, { data: orders }] = await Promise.all([
    query.graph({
      entity: "product",
      fields: ["id", "handle", "title", "metadata"],
    }),
    query.graph({
      entity: "order",
      fields: [
        "id",
        "region_id",
        "currency_code",
        "metadata",
        "items.id",
        "items.product_id",
        "items.quantity",
      ],
    }),
  ])

  const productRows = Array.isArray(products) ? products : []
  const productsById = new Map<string, { id?: string; metadata?: Record<string, unknown> | null }>()
  const attributedProducts = productRows.map((product) => {
    const merchant = resolveProductMerchant(product)
    if (typeof product.id === "string") {
      productsById.set(product.id, product)
    }
    return {
      product_id: product.id,
      handle: product.handle ?? null,
      merchant_id: merchant.merchant_id,
      merchant_code: merchant.merchant_code,
      is_self_operated: merchant.is_self_operated,
      explicitly_stamped: product.metadata?.merchant_id === merchant.merchant_id,
    }
  })

  const orderRows = Array.isArray(orders) ? orders : []
  const attributedOrders = orderRows.map((order) => {
    const items = Array.isArray(order.items) ? order.items : []
    const derived = deriveOrderMerchantOwnership(items, productsById)
    return {
      order_id: order.id,
      region_id: order.region_id ?? null,
      currency_code: order.currency_code ?? null,
      primary_merchant_id: derived.primary_merchant_id,
      primary_merchant_code: derived.primary_merchant_code,
      is_single_merchant: derived.is_single_merchant,
      split_ready_groups: derived.split_ready_groups,
      explicitly_stamped: order.metadata?.merchant_id === derived.primary_merchant_id,
    }
  })

  res.json({
    default_merchant: DEFAULT_SELF_MERCHANT,
    product_count: attributedProducts.length,
    order_count: attributedOrders.length,
    products: attributedProducts.slice(0, 100),
    orders: attributedOrders.slice(0, 100),
  })
}
