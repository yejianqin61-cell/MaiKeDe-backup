/**
 * B2 / R-6 recheck, part 3: determinism of the category-move rejection and what the hook sees.
 * Run: npx medusa exec ./.b2r6-recheck/check-r6c.ts
 */
import fs from "node:fs"
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createProductsWorkflow,
  deleteProductsWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"

const results: { label: string; actual: string; ok: boolean }[] = []
const log = (label: string, ok: boolean, actual: string) => {
  results.push({ label, ok, actual })
  console.info(`R6C ${ok ? "PASS" : "FAIL"} ${label} :: ${actual}`)
}
const errText = (e: unknown): string => {
  const t = e as { message?: string; type?: string; cause?: { message?: string } }
  return [t?.message ?? String(e), t?.type ?? "", t?.cause?.message ?? ""].join(" | ")
}
const ROOT = "B2X R6 Move"
const RULE = "Move Rule"
const PLAIN = "Move Plain"
const P = "b2xr6c-"
const one = (v: unknown): { id: string } => (Array.isArray(v) ? (v[0] as { id: string }) : (v as { id: string }))

export default async function b2xr6c({ container }: { container: MedusaContainer }) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  const productService = container.resolve(Modules.PRODUCT) as any
  const { data: channels } = await query.graph({ entity: "sales_channel", fields: ["id"] })
  const { data: profiles } = await query.graph({ entity: "shipping_profile", fields: ["id"] })
  const salesChannels = (channels as { id: string }[]).map((c) => ({ id: c.id }))
  const shippingProfileId = (profiles[0] as { id: string }).id

  const { data: catData } = await query.graph({ entity: "product_category", fields: ["id", "name", "metadata"] })
  const all = catData as { id: string; name: string; metadata?: any }[]
  const startMeta = new Map(all.map((c) => [c.id, { ...(c.metadata ?? {}) }]))
  const find = (n: string) => all.find((c) => c.name === n)?.id
  const created: string[] = []
  let rootId = find(ROOT); let ruleId = find(RULE); let plainId = find(PLAIN)
  if (!rootId) { rootId = one(await productService.createProductCategories({ name: ROOT, is_active: true, is_internal: false, rank: 0, metadata: {} })).id; created.push(rootId) }
  if (!ruleId) { ruleId = one(await productService.createProductCategories({ name: RULE, parent_category_id: rootId, is_active: true, is_internal: false, rank: 0, metadata: {} })).id; created.push(ruleId) }
  if (!plainId) { plainId = one(await productService.createProductCategories({ name: PLAIN, is_active: true, is_internal: false, rank: 0, metadata: {} })).id; created.push(plainId) }
  const A = ruleId as string
  const N = plainId as string
  await productService.updateProductCategories(A, { metadata: { ...(startMeta.get(A) ?? {}), required_certifications: ["OEKO-TEX"] } })

  const links = async (id: string) => {
    const rows = await pg("product_category_product as pcp")
      .join("product_category as pc", "pc.id", "pcp.product_category_id")
      .select("pc.name as name").where("pcp.product_id", id)
    return (rows as { name: string }[]).map((r) => r.name).sort().join(",")
  }
  const row = async (handle: string) => {
    const r = await pg("product").select("id", "status").where({ handle })
    return r[0] as { id: string; status: string } | undefined
  }

  try {
    for (let i = 1; i <= 3; i++) {
      await createProductsWorkflow(container).run({
        input: {
          products: [{
            title: `B2X R6C move ${i}`,
            handle: `${P}move-${i}`,
            status: "published",
            categories: [{ id: N }],
            options: [{ title: "Size", values: ["M"] }],
            variants: [{ title: `B2X R6C move ${i} M`, sku: `B2XR6C-${i}-M`, options: { Size: "M" }, prices: [{ amount: 10, currency_code: "usd" }], manage_inventory: false }],
            sales_channels: salesChannels,
            shipping_profile_id: shippingProfileId,
            metadata: {},
          }],
        },
      })
      const r = await row(`${P}move-${i}`)
      const before = await links(r?.id as string)
      let err: unknown = null
      try {
        await updateProductsWorkflow(container).run({ input: { products: [{ id: r?.id, categories: [{ id: A }] }] } })
      } catch (e) { err = e }
      const immediately = await links(r?.id as string)
      const stored = await query.graph({ entity: "product", fields: ["id", "status", "categories.id", "categories.name"], filters: { id: r?.id } })
      const storedCats = ((stored.data[0] as { categories?: { name: string }[] })?.categories ?? []).map((c) => c.name).sort().join(",")
      await new Promise((res) => setTimeout(res, 2500))
      const after2s = await links(r?.id as string)
      const after = await row(`${P}move-${i}`)
      const blocked = /publication-blocked/.test(errText(err))
      log(`move ${i}: rejected as expected`, blocked, errText(err).slice(0, 120))
      log(`move ${i}: category links after the rejection`, immediately === before && after2s === before,
        `before="${before}" immediately="${immediately}" query-graph="${storedCats}" after2.5s="${after2s}" status=${after?.status}`)
    }
  } finally {
    await productService.updateProductCategories(A, { metadata: startMeta.get(A) ?? {} }).catch(() => void 0)
    for (const [id, metadata] of startMeta) if (!created.includes(id)) await productService.updateProductCategories(id, { metadata }).catch(() => void 0)
    const { data: allP } = await query.graph({ entity: "product", fields: ["id", "handle"] })
    const ids = (allP as { id: string; handle: string }[]).filter((p) => p.handle?.startsWith(P)).map((p) => p.id)
    if (ids.length) await deleteProductsWorkflow(container).run({ input: { ids } })
    console.info(`R6C cleanup: deleted ${ids.length} sample products`)
    for (const id of [...created].reverse()) await productService.deleteProductCategories(id).catch(() => void 0)
  }

  const failed = results.filter((r) => !r.ok).length
  const out = process.env.B2R6X_OUT3
  if (out) fs.writeFileSync(out, JSON.stringify({ total: results.length, failed, results }, null, 2), "utf8")
  console.info("R6C_SUMMARY " + JSON.stringify({ total: results.length, failed }))
  if (failed) process.exitCode = 1
}
