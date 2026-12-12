import fs from "node:fs"
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * B2 / R-6 independent recheck (maikede-test): read-only DB snapshot.
 * Reads the b2x2 samples straight from Postgres to check what really landed.
 * Run: npx medusa exec ./.b2x2-scratch/db-probe.ts
 */
export default async function b2x2DbProbe({ container }: { container: MedusaContainer }) {
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  const out: Record<string, unknown> = { at: new Date().toISOString() }

  const products = await pg("product")
    .select("id", "handle", "status", "metadata", "deleted_at")
    .whereLike("handle", "b2x2-%")
  out.samples = await Promise.all(
    (products as Record<string, any>[]).map(async (row) => {
      const cats = await pg("product_category_product as pcp")
        .join("product_category as pc", "pc.id", "pcp.product_category_id")
        .select("pc.id", "pc.name")
        .where("pcp.product_id", row.id)
      const metadata = row.metadata ?? {}
      const number = typeof metadata.certification_number === "string" ? metadata.certification_number : metadata.certification_number
      return {
        handle: row.handle,
        status: row.status,
        deleted_at: row.deleted_at,
        metadata,
        certification_number_hex: typeof number === "string" ? Buffer.from(number, "utf8").toString("hex") : null,
        categories: (cats as Record<string, any>[]).map((c) => c.name),
        category_ids: (cats as Record<string, any>[]).map((c) => c.id),
      }
    })
  )

  const cats = await pg("product_category").select("id", "name", "metadata").whereLike("name", "B2X2 %")
  out.categories = (cats as Record<string, any>[]).map((c) => ({
    id: c.id,
    name: c.name,
    required_certifications: c.metadata?.required_certifications ?? null,
  }))

  const [{ count: productCount }] = await pg("product").count("* as count").whereNull("deleted_at")
  const [{ count: skuCount }] = await pg("product_variant").count("* as count").whereNull("deleted_at")
  out.active_products = Number(productCount)
  out.active_skus = Number(skuCount)
  out.active_b2x2_products = (out.samples as { deleted_at: unknown }[]).filter((s) => !s.deleted_at).length

  const json = JSON.stringify(out, null, 2)
  const path = process.env.B2X2_DB_OUT
  if (path) fs.writeFileSync(path, json, "utf8")
  console.info("B2X2DB " + json)
}
