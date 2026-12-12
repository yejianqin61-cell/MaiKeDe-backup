/**
 * B2 / R-6 recheck, part 2: focused probes on the failures from part 1.
 * Run: npx medusa exec ./.b2r6-recheck/check-r6b.ts
 */
import fs from "node:fs"
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createProductsWorkflow,
  deleteProductsWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"

type Row = { label: string; expected: string; actual: string; ok: boolean; note?: string }
const results: Row[] = []
const log = (label: string, ok: boolean, expected: string, actual: string, note?: string) => {
  results.push({ label, ok, expected, actual, note })
  console.info(`R6B ${ok ? "PASS" : "FAIL"} ${label}\n   expected: ${expected}\n   actual:   ${actual}`)
}
const errText = (e: unknown): string => {
  const t = e as { message?: string; type?: string; cause?: { message?: string } }
  return [t?.message ?? String(e), t?.cause?.message ?? ""].filter(Boolean).join(" | ")
}
const isBlock = (e: unknown): boolean => /\[publication-blocked\]/.test(errText(e))

const ROOT = "B2X R6 Probe"
const CHILD = "Probe Outerwear"
const PLAIN = "Probe Plain"
const P = "b2xr6b-"
const one = (v: unknown): { id: string } => (Array.isArray(v) ? (v[0] as { id: string }) : (v as { id: string }))

export default async function b2xr6b({ container }: { container: MedusaContainer }) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  const productService = container.resolve(Modules.PRODUCT) as any
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER) as any

  const { data: channels } = await query.graph({ entity: "sales_channel", fields: ["id"] })
  const { data: profiles } = await query.graph({ entity: "shipping_profile", fields: ["id"] })
  const salesChannels = (channels as { id: string }[]).map((c) => ({ id: c.id }))
  const shippingProfileId = (profiles[0] as { id: string }).id

  const db = async (handle: string) => {
    const rows = await pg("product").select("id", "handle", "status", "title", "metadata").where({ handle })
    return rows[0] as { id: string; status: string; title: string; metadata: any } | undefined
  }
  const cats = async (id: string) => {
    const rows = await pg("product_category_product as pcp")
      .join("product_category as pc", "pc.id", "pcp.product_category_id")
      .select("pc.name as name").where("pcp.product_id", id)
    return (rows as { name: string }[]).map((r) => r.name).sort().join(",")
  }
  const liveCounts = async () => {
    const products = await pg("product").whereNull("deleted_at").count("* as n").first()
    const variants = await pg("product_variant").whereNull("deleted_at").count("* as n").first()
    const categories = await pg("product_category").count("* as n").first()
    return { products: Number(products?.n ?? 0), variants: Number(variants?.n ?? 0), categories: Number(categories?.n ?? 0) }
  }

  const { data: catData } = await query.graph({ entity: "product_category", fields: ["id", "name", "parent_category_id", "metadata"] })
  const allCats = catData as { id: string; name: string; metadata?: any }[]
  const startMeta = new Map(allCats.map((c) => [c.id, { ...(c.metadata ?? {}) }]))
  const find = (n: string) => allCats.find((c) => c.name === n)?.id

  let rootId = find(ROOT); let childId = find(CHILD); let plainId = find(PLAIN)
  const createdCats: string[] = []
  if (!rootId) { rootId = one(await productService.createProductCategories({ name: ROOT, is_active: true, is_internal: false, rank: 0, metadata: {} })).id; createdCats.push(rootId) }
  if (!childId) { childId = one(await productService.createProductCategories({ name: CHILD, parent_category_id: rootId, is_active: true, is_internal: false, rank: 0, metadata: {} })).id; createdCats.push(childId) }
  if (!plainId) { plainId = one(await productService.createProductCategories({ name: PLAIN, is_active: true, is_internal: false, rank: 0, metadata: {} })).id; createdCats.push(plainId) }
  const A = childId as string
  const N = plainId as string

  const setRule = async (id: string, rule: unknown) => {
    const metadata: any = { ...(startMeta.get(id) ?? {}) }
    if (rule === undefined) delete metadata.required_certifications
    else metadata.required_certifications = rule
    await productService.updateProductCategories(id, { metadata })
  }
  const build = (suffix: string, opts: { status?: string; metadata?: any; categories?: { id: string }[] } = {}) => ({
    title: `B2X R6B ${suffix}`,
    handle: `${P}${suffix}`,
    status: opts.status ?? "draft",
    categories: opts.categories ?? [{ id: A }],
    options: [{ title: "Size", values: ["M", "L"] }],
    variants: ["M", "L"].map((size) => ({
      title: `B2X R6B ${suffix} ${size}`,
      sku: `B2XR6B-${suffix.toUpperCase()}-${size}`,
      options: { Size: size },
      prices: [{ amount: 50, currency_code: "usd" }],
      manage_inventory: false,
    })),
    sales_channels: salesChannels,
    shipping_profile_id: shippingProfileId,
    metadata: opts.metadata ?? {},
  })
  const create = (suffix: string, opts = {}) => createProductsWorkflow(container).run({ input: { products: [build(suffix, opts)] } })
  const attempt = async (fn: () => Promise<unknown>) => { try { await fn(); return null } catch (e) { return e } }

  const before = await liveCounts()
  console.info("R6B baseline " + JSON.stringify(before))

  try {
    await setRule(A, ["OEKO-TEX"])

    // P1: de-certification by blanking the number (metadata is merged, so keys cannot be 'dropped')
    await create("decert", { metadata: { certification_type: "OEKO-TEX", certification_number: "B2X-9" } })
    const p1 = await db(`${P}decert`)
    await updateProductsWorkflow(container).run({ input: { products: [{ id: p1?.id, status: "published" }] } })
    const p1pub = await db(`${P}decert`)
    log("P1 certified draft publishes", p1pub?.status === "published", "status=published (SQL)", `status=${p1pub?.status}`)
    const eP1 = await attempt(() => updateProductsWorkflow(container).run({ input: { products: [{ id: p1?.id, metadata: { certification_number: "" } }] } }))
    const p1after = await db(`${P}decert`)
    log("P2 blanking the certificate number on a published product is rejected", isBlock(eP1), "invalid_data + [publication-blocked]", eP1 ? errText(eP1).slice(0, 200) : "no error")
    log("P2b rollback keeps the stored number", p1after?.metadata?.certification_number === "B2X-9", 'metadata.certification_number="B2X-9" (SQL)', `metadata=${JSON.stringify(p1after?.metadata)}`)

    // P3: merging semantics itself
    await updateProductsWorkflow(container).run({ input: { products: [{ id: p1?.id, metadata: { certification_issuer: "SGS" } }] } })
    const p1merge = await db(`${P}decert`)
    log("P3 metadata updates merge instead of replacing", p1merge?.metadata?.certification_number === "B2X-9" && p1merge?.metadata?.certification_issuer === "SGS",
      "old and new keys both stored", JSON.stringify(p1merge?.metadata))

    // P4: rejected category move - does the link survive the failure?
    await create("movein", { status: "published", categories: [{ id: N }] })
    const mv = await db(`${P}movein`)
    const catsBefore = await cats(mv?.id as string)
    const eP4 = await attempt(() => updateProductsWorkflow(container).run({ input: { products: [{ id: mv?.id, categories: [{ id: A }] }] } }))
    const catsAfter = await cats(mv?.id as string)
    const mvAfter = await db(`${P}movein`)
    log("P4 adding a rule category to a published product is rejected", isBlock(eP4), "invalid_data + [publication-blocked]", eP4 ? errText(eP4).slice(0, 160) : "no error")
    log("P4b the rejected move does not persist the category link",
      catsAfter === catsBefore, `categories stay "${catsBefore}" (SQL)`, `categories now "${catsAfter}" (before: "${catsBefore}")`,
      catsAfter !== catsBefore ? "partial rollback: category link changed although the workflow threw; product is now published in a rule category without any certificate" : undefined)
    log("P4c status after the rejected move", mvAfter?.status === "published", "status unchanged (published)", `status=${mvAfter?.status}`)
    // can it be pulled back to draft, i.e. is the inconsistent row fixable from the UI?
    const eP4d = await attempt(() => updateProductsWorkflow(container).run({ input: { products: [{ id: mv?.id, status: "draft" }] } }))
    const mvDraft = await db(`${P}movein`)
    log("P4d the now-misplaced product can be set back to draft", eP4d === null && mvDraft?.status === "draft", "status=draft, no error", eP4d ? errText(eP4d).slice(0, 160) : `status=${mvDraft?.status}`, eP4d ? "the row cannot even be pulled back to draft" : undefined)

    // P5: title edit together with a rejected publish - is the title rolled back?
    await create("atomic")
    const at = await db(`${P}atomic`)
    const eP5 = await attempt(() => updateProductsWorkflow(container).run({ input: { products: [{ id: at?.id, title: "B2X R6B atomic renamed", status: "published" }] } }))
    const atAfter = await db(`${P}atomic`)
    log("P5 a rejected publish with a title change in the same call", isBlock(eP5), "invalid_data + [publication-blocked]", eP5 ? errText(eP5).slice(0, 160) : "no error")
    log("P5b the title change is rolled back with it", atAfter?.title === "B2X R6B atomic", 'title stays "B2X R6B atomic" (SQL)', `title="${atAfter?.title}"`,
      atAfter?.title !== "B2X R6B atomic" ? "partial write: title changed although the workflow failed" : undefined)

    // P6: unpublishing a legacy published product in a rule category without certificates
    await create("unpublish", { status: "published", categories: [{ id: N }] })
    const up = await db(`${P}unpublish`)
    const upPub = await db(`${P}unpublish`)
    const eP6 = await attempt(() => updateProductsWorkflow(container).run({ input: { products: [{ id: up?.id, status: "draft" }] } }))
    const upAfter = await db(`${P}unpublish`)
    log("P6 unpublishing a product that would fail the gate is allowed", eP6 === null && upAfter?.status === "draft", "status=draft, no error", eP6 ? errText(eP6).slice(0, 160) : `status=${upAfter?.status}`)

    // P7: empty-string type counts as missing
    await create("emptytype", { metadata: { certification_type: "  ", certification_number: "X-1" } })
    const et = await db(`${P}emptytype`)
    const eP7 = await attempt(() => updateProductsWorkflow(container).run({ input: { products: [{ id: et?.id, status: "published" }] } }))
    log("P7 a whitespace-only certification type does not satisfy the rule", isBlock(eP7), "invalid_data + [publication-blocked]", eP7 ? errText(eP7).slice(0, 160) : "no error")
  } finally {
    await setRule(A, undefined).catch(() => void 0)
    for (const [id, metadata] of startMeta) if (!createdCats.includes(id)) await productService.updateProductCategories(id, { metadata }).catch(() => void 0)
    const { data: all } = await query.graph({ entity: "product", fields: ["id", "handle"] })
    const ids = (all as { id: string; handle: string }[]).filter((p) => p.handle?.startsWith(P)).map((p) => p.id)
    if (ids.length) await deleteProductsWorkflow(container).run({ input: { ids } })
    console.info(`R6B cleanup: deleted ${ids.length} sample products`)
    for (const id of [...createdCats].reverse()) await productService.deleteProductCategories(id).catch(() => void 0)
  }

  const after = await liveCounts()
  console.info("R6B after " + JSON.stringify(after))
  const summary = { baseline: before, after, total: results.length, failed: results.filter((r) => !r.ok).length, results }
  const out = process.env.B2R6X_OUT2
  if (out) fs.writeFileSync(out, JSON.stringify(summary, null, 2), "utf8")
  console.info("R6B_SUMMARY " + JSON.stringify({ total: summary.total, failed: summary.failed, baseline: before, after }))
  if (summary.failed) {
    console.error("R6B FAILURES: " + results.filter((r) => !r.ok).map((r) => r.label).join("; "))
    process.exitCode = 1
  }
  logger.info("R6B done")
}
