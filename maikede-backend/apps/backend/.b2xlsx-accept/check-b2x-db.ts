import fs from "node:fs"
import path from "node:path"
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/** Read-only: dump every product whose handle starts with the given prefix. */
const OUT =
  process.env.B2X_DB_OUT ??
  path.join(__dirname, "..", ".b2xlsx-accept", "db-check.json")

const PREFIXES = (process.env.B2X_PREFIXES ?? "maikede-b2x-")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)

export default async function check_b2x_db({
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
      "title",
      "status",
      "metadata",
      "categories.id",
      "categories.name",
      "categories.parent_category_id",
      "variants.id",
      "variants.title",
      "variants.sku",
    ],
  })

  type P = {
    id: string
    handle: string
    title: string
    status: string
    metadata?: Record<string, unknown> | null
    categories?: { id: string; name: string; parent_category_id?: string | null }[]
    variants?: { id: string; title: string; sku?: string }[]
  }
  const all = products as P[]
  const mine = all.filter((p) =>
    PREFIXES.some((prefix) => (p.handle ?? "").startsWith(prefix))
  )

  const summary = {
    checkedAt: new Date().toISOString(),
    prefixes: PREFIXES,
    totalProductsInDb: all.length,
    matchedProducts: mine.length,
    products: mine
      .map((p) => ({
        id: p.id,
        handle: p.handle,
        title: p.title,
        status: p.status,
        metadata: p.metadata ?? null,
        categories: (p.categories ?? []).map((c) => ({
          id: c.id,
          name: c.name,
          parent_category_id: c.parent_category_id ?? null,
        })),
        skus: (p.variants ?? []).map((v) => v.sku).sort(),
        variantTitles: (p.variants ?? []).map((v) => v.title),
      }))
      .sort((a, b) => a.handle.localeCompare(b.handle)),
    distinctSkus: Array.from(
      new Set(mine.flatMap((p) => (p.variants ?? []).map((v) => v.sku)))
    ).sort(),
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2), "utf8")
  console.info(`B2X_DB_OUT ${OUT}`)
  console.info(
    `B2X_DB_SUMMARY products=${summary.matchedProducts} skus=${summary.distinctSkus.length} dbTotal=${summary.totalProductsInDb}`
  )
  console.info(`B2X_DB_SKUS ${JSON.stringify(summary.distinctSkus)}`)
  for (const p of summary.products) {
    console.info(
      `B2X_DB_PRODUCT handle=${p.handle} skus=${p.skus.join("+")} cats=${p.categories
        .map((c) => c.name)
        .join(">")} metadataKeys=${Object.keys(p.metadata ?? {}).sort().join("|")}`
    )
  }
}
