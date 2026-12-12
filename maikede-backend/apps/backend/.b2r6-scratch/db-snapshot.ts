/**
 * Phase B2 / R-6 evidence: read-only database snapshot after the gate check.
 *   npx medusa exec ./.b2r6-scratch/db-snapshot.ts
 */
import fs from "node:fs"
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

export default async function b2r6_db_snapshot({
  container,
}: {
  container: MedusaContainer
}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: products } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "handle",
      "status",
      "metadata",
      "categories.id",
      "categories.name",
      "categories.parent_category_id",
      "categories.metadata",
      "variants.id",
      "variants.sku",
    ],
  })
  const { data: categories } = await query.graph({
    entity: "product_category",
    fields: ["id", "name", "parent_category_id", "metadata"],
  })
  const handles = (products as { handle: string }[]).map((p) => p.handle)
  const snapshot = {
    takenAt: new Date().toISOString(),
    productCount: products.length,
    variantCount: (products as { variants?: unknown[] }[]).reduce(
      (total, product) => total + (product.variants?.length ?? 0),
      0
    ),
    b2r6Products: handles.filter((handle) => handle?.startsWith("maikede-b2r6-")),
    b2r6Categories: (categories as { name: string }[])
      .filter((category) => category.name.startsWith("B2 "))
      .map((category) => category.name),
    categoriesWithCertificationRule: (categories as { name: string; metadata?: Record<string, unknown> }[])
      .filter((category) => category.metadata?.required_certifications)
      .map((category) => ({
        name: category.name,
        metadata: category.metadata,
      })),
  }
  const out = process.env.B2_R6_SNAPSHOT
  const json = JSON.stringify(snapshot, null, 2)
  if (out) {
    fs.writeFileSync(out, json, "utf8")
  }
  console.info("R6_DB_SNAPSHOT " + json)
}
