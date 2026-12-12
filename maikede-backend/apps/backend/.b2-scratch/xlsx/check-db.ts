import fs from "node:fs"
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Read-only B2 Excel check: dumps regions and the requested products
 * (categories, SKUs, metadata, price currency) straight to a UTF-8 JSON file,
 * so evidence does not depend on console encoding or on the import script's own
 * summary. Handles come from B2_CHECK_HANDLES as JSON, output from B2_OUT.
 */
export default async function check_b2_xlsx_db({
  container,
}: {
  container: MedusaContainer
}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const handles = JSON.parse(process.env.B2_CHECK_HANDLES ?? "[]") as string[]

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
    filters: { handle: handles },
  })
  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id", "name", "currency_code"],
  })
  const { data: all } = await query.graph({
    entity: "product",
    fields: ["id", "handle"],
  })

  const report = {
    checkedAt: new Date().toISOString(),
    requestedHandles: handles,
    found: products.length,
    totalProductsInDb: all.length,
    regions,
    products,
  }
  const serialized = JSON.stringify(report, null, 2)

  if (process.env.B2_OUT) {
    fs.writeFileSync(process.env.B2_OUT, serialized, "utf8")
  }
  console.info(
    "B2_DB_CHECK " +
      JSON.stringify({
        found: report.found,
        totalProductsInDb: report.totalProductsInDb,
        regions: regions.map((region) => ({
          name: region.name,
          currencyCodeLength: String(region.currency_code).length,
        })),
        out: process.env.B2_OUT ?? null,
      })
  )
}
