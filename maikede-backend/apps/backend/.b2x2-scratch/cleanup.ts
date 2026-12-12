import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * B2 / R-6 recheck (maikede-test): remove the b2x2- sample products and the
 * B2X2 sample categories used by b2x2-api3.mjs. Nothing else is touched.
 * Run: npx medusa exec ./.b2x2-scratch/cleanup.ts
 */
export default async function b2x2Cleanup({ container }: { container: MedusaContainer }) {
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  const rows = await pg("product").select("id", "handle").whereLike("handle", "b2x2-%")
  for (const row of rows as { id: string; handle: string; deleted_at?: string | null }[]) {
    await pg("product").where("id", row.id).del()
    console.info(`deleted product ${row.handle}`)
  }
  const cats = await pg("product_category").select("id", "name").whereLike("name", "B2X2 %")
  for (const c of cats as { id: string; name: string }[]) {
    await pg("product_category_product").where("product_category_id", c.id).del()
    await pg("product_category").where("id", c.id).del()
    console.info(`deleted category ${c.name} (${c.id})`)
  }
  const leftProducts = (await pg("product").select("id").whereLike("handle", "b2x2-%")) as unknown[]
  const leftCats = (await pg("product_category").select("id").whereLike("name", "B2X2 %")) as unknown[]
  console.info(`remaining b2x2 products=${leftProducts.length} categories=${leftCats.length}`)
}
