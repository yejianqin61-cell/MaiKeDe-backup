import type { MedusaContainer } from "@medusajs/framework"
import fs from "node:fs"
import path from "node:path"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Read-only DB dump for the independent B2 Excel re-check (maikede-test side).
 * Writes UTF-8 JSON to the path in READBACK_OUT. No writes to any table.
 */
export default async function b2x_recheck_dump({ container }: { container: MedusaContainer }) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const out = process.env.READBACK_OUT as string
  const handles = process.env.READBACK_HANDLES?.split(",").filter(Boolean) ?? []

  const { data: categories } = await query.graph({
    entity: "product_category",
    fields: ["id", "name", "parent_category_id", "parent_category.name"],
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
      "variants.id",
      "variants.sku",
      "variants.title",
      "variants.prices.amount",
      "variants.prices.currency_code",
    ],
    filters: handles.length ? { handle: handles } : undefined,
  })
  const { data: allProducts } = await query.graph({ entity: "product", fields: ["id"] })
  const { data: allVariants } = await query.graph({ entity: "variant", fields: ["id", "sku"] })

  const payload = {
    at: new Date().toISOString(),
    totals: { products: allProducts.length, variants: allVariants.length },
    categories: categories.map((c: any) => ({
      id: c.id,
      name: c.name,
      parent_category_id: c.parent_category_id,
      parent_name: c.parent_category?.name ?? null,
    })),
    products: products.map((p: any) => ({
      handle: p.handle,
      title: p.title,
      status: p.status,
      metadata: p.metadata,
      categories: (p.categories ?? []).map((c: any) => ({ id: c.id, name: c.name, parent: c.parent_category_id })),
      variants: (p.variants ?? []).map((v: any) => ({
        sku: v.sku,
        title: v.title,
        prices: (v.prices ?? []).map((pr: any) => ({ amount: pr.amount, currency_code: pr.currency_code, code_hex: Buffer.from(String(pr.currency_code)).toString("hex") })),
      })),
    })),
    totalSkus: allVariants.map((v: any) => v.sku),
  }
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify(payload, null, 2), "utf8")
  console.info(`READBACK_WRITTEN ${out} products=${products.length} totals=${allProducts.length}/${allVariants.length}`)
}
