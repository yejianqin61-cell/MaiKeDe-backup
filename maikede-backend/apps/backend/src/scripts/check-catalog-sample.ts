import assert from "node:assert/strict"
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/** Repeatable Phase B1 check against the local Medusa database. */
export default async function check_catalog_sample({ container }: { container: MedusaContainer }) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: parents } = await query.graph({
    entity: "product_category",
    fields: ["id", "name", "parent_category_id"],
    filters: { name: "Workwear", parent_category_id: null },
  })
  assert.equal(parents.length, 1, "expected one root Workwear category")

  const { data: children } = await query.graph({
    entity: "product_category",
    fields: ["id", "name", "parent_category_id"],
    filters: { name: "Jackets", parent_category_id: parents[0].id },
  })
  assert.equal(children.length, 1, "expected one Jackets child category")

  const { data: products } = await query.graph({
    entity: "product",
    fields: ["id", "handle", "metadata", "categories.id", "variants.sku"],
    filters: { handle: "maikede-catalog-sample" },
  })
  assert.equal(products.length, 1, "expected one catalog sample product")
  const product = products[0]
  assert.ok(product.categories?.some((category: any) => category?.id === children[0].id))
  assert.deepEqual(
    product.variants?.map((variant: any) => variant?.sku).sort(),
    ["MKD-CAT-L", "MKD-CAT-M"]
  )
  assert.equal(product.metadata?.description_en, "Lightweight sample jacket.")
  assert.equal(product.metadata?.description_zh, "轻量样品外套。")
  console.info("Phase B1 catalog sample: category, two SKUs, bilingual descriptions verified")
}
