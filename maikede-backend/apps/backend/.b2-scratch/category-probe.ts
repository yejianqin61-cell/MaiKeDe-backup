import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

const HANDLES = ["maikede-b2-fixture-jacket", "maikede-b2-fixture-overshirt"]

export default async function category_probe({
  container,
}: {
  container: MedusaContainer
}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: categories } = await query.graph({
    entity: "product_category",
    fields: ["id", "name", "parent_category_id", "is_active", "is_internal"],
  })

  const { data: products } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "handle",
      "title",
      "status",
      "metadata",
      "categories.id",
      "categories.name",
      "categories.parent_category_id",
      "variants.sku",
      "variants.title",
      "variants.options.value",
      "variants.price_set.prices.amount",
      "variants.price_set.prices.currency_code",
    ],
    filters: { handle: HANDLES },
  })

  const { data: countRows } = await query.graph({
    entity: "product",
    fields: ["id", "handle"],
  })

  const payload = {
    categories: categories.map((c: Record<string, unknown>) => ({
      id: c.id,
      name: c.name,
      parent_category_id: c.parent_category_id,
    })),
    products: (products as Record<string, any>[]).map((p) => ({
      id: p.id,
      handle: p.handle,
      title: p.title,
      status: p.status,
      metadata: p.metadata,
      categories: (p.categories ?? []).map((c: Record<string, unknown>) => ({
        id: c.id,
        name: c.name,
        parent_category_id: c.parent_category_id,
      })),
      variants: (p.variants ?? []).map((v: Record<string, any>) => ({
        sku: v.sku,
        title: v.title,
        option: v.options?.[0]?.value,
        prices: (v.price_set?.prices ?? []).map((pr: Record<string, unknown>) => ({
          amount: pr.amount,
          currency: pr.currency_code,
        })),
      })),
    })),
    totalProductsInDb: (countRows as unknown[]).length,
  }
  console.info("B2_PROBE " + JSON.stringify(payload))
}
