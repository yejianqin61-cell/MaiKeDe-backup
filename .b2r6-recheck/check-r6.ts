/**
 * B2 / R-6 independent recheck (maikede-test). Own fixtures, own criteria.
 * Run from maikede-backend/apps/backend:
 *   npx medusa exec ./../../.b2r6-recheck/check-r6.ts
 * Writes JSON to B2R6X_OUT (absolute path).
 */
import fs from "node:fs"
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  batchProductsWorkflow,
  createProductsWorkflow,
  deleteProductsWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"

type Row = { label: string; expected: string; actual: string; ok: boolean; note?: string }
const results: Row[] = []
const log = (label: string, ok: boolean | null, expected: string, actual: string, note?: string) => {
  const verdict = ok === null ? "NOTE" : ok ? "PASS" : "FAIL"
  results.push({ label, ok: ok === true, expected, actual, note })
  console.info(`R6X ${verdict} ${label}\n   expected: ${expected}\n   actual:   ${actual}`)
}

const errText = (e: unknown): string => {
  const t = e as { message?: string; type?: string; cause?: { message?: string } }
  return [t?.message ?? String(e), t?.cause?.message ?? ""].filter(Boolean).join(" | ")
}
const isBlock = (e: unknown): boolean =>
  /\[publication-blocked\]/.test(errText(e)) && /invalid_data/i.test(String((e as { type?: string })?.type ?? ""))

const ROOT_A = "B2X R6 Recheck"
const CHILD_A = "Test Parkas"
const ROOT_B = "B2X Unregulated"
const CHILD_B = "Plain Socks"
const P = "b2xr6-"

const one = (v: unknown): { id: string } => (Array.isArray(v) ? (v[0] as { id: string }) : (v as { id: string }))

export default async function b2xr6_recheck({ container }: { container: MedusaContainer }) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  const productService = container.resolve(Modules.PRODUCT) as any

  const { data: channels } = await query.graph({ entity: "sales_channel", fields: ["id"] })
  const { data: profiles } = await query.graph({ entity: "shipping_profile", fields: ["id"] })
  if (!channels?.length || !profiles?.length) {
    console.error("R6X ENV: no sales channel or shipping profile")
    process.exit(2)
  }
  const salesChannels = (channels as { id: string }[]).map((c) => ({ id: c.id }))
  const shippingProfileId = (profiles[0] as { id: string }).id

  const dbProduct = async (handle: string) => {
    const rows = await pg("product").select("id", "handle", "status", "title", "metadata").where({ handle })
    return rows[0] as { id: string; handle: string; status: string; title: string; metadata: any } | undefined
  }
  const dbCategoryIdsOf = async (productId: string) => {
    const rows = await pg("product_category_product as pcp")
      .join("product_category as pc", "pc.id", "pcp.product_category_id")
      .select("pc.name as name")
      .where("pcp.product_id", productId)
    return (rows as { name: string }[]).map((r) => r.name).sort()
  }
  const counts = async () => {
    const prod = await pg("product").count("* as n").first()
    const vari = await pg("product_variant").count("* as n").first()
    const cat = await pg("product_category").count("* as n").first()
    return { products: Number(prod.n), variants: Number(vari), categories: Number(cat.n) }
  }

  const loadCategories = async () => {
    const { data } = await query.graph({
      entity: "product_category",
      fields: ["id", "name", "parent_category_id", "metadata"],
    })
    return data as { id: string; name: string; parent_category_id?: string | null; metadata?: any }[]
  }
  const existing = await loadCategories()
  const metadataStart = new Map<string, any>()
  for (const c of existing) metadataStart.set(c.id, { ...(c.metadata ?? {}) })

  const before = await counts()
  console.info("R6X baseline " + JSON.stringify(before))

  const catByName = (name: string) => existing.find((c) => c.name === name)
  let rootA = catByName(ROOT_A)?.id
  let childA = catByName(CHILD_A)?.id
  let rootB = catByName(ROOT_B)?.id
  let childB = catByName(CHILD_B)?.id
  const createdCats: string[] = []
  if (!rootA) { rootA = one(await productService.createProductCategories({ name: ROOT_A, is_active: true, is_internal: false, rank: 0, metadata: {} })).id; createdCats.push(rootA) }
  if (!childA) { childA = one(await productService.createProductCategories({ name: CHILD_A, parent_category_id: rootA, is_active: true, is_internal: false, rank: 0, metadata: {} })).id; createdCats.push(childA) }
  if (!rootB) { rootB = one(await productService.createProductCategories({ name: ROOT_B, is_active: true, is_internal: false, rank: 0, metadata: {} })).id; createdCats.push(rootB) }
  if (!childB) { childB = one(await productService.createProductCategories({ name: CHILD_B, parent_category_id: rootB, is_active: true, is_internal: false, rank: 0, metadata: {} })).id; createdCats.push(childB) }
  const A = childA as string
  const B = childB as string
  const RA = rootA as string
  const RB = rootB as string

  const setRule = async (categoryId: string, rule: unknown) => {
    const map = metadataStart.get(categoryId) ?? {}
    const metadata: any = { ...map }
    if (rule === undefined) delete metadata.required_certifications
    else metadata.required_certifications = rule
    await productService.updateProductCategories(categoryId, { metadata })
  }

  const build = (suffix: string, opts: { status?: string; metadata?: any; categories?: { id: string }[] } = {}) => ({
    title: `B2X R6 ${suffix}`,
    handle: `${P}${suffix}`,
    status: opts.status ?? "draft",
    categories: opts.categories ?? [{ id: A }],
    options: [{ title: "Size", values: ["M", "L"] }],
    variants: ["M", "L"].map((size) => ({
      title: `B2X R6 ${suffix} ${size}`,
      sku: `B2XR6-${suffix.toUpperCase()}-${size}`,
      options: { Size: size },
      prices: [{ amount: 50, currency_code: "usd" }],
      manage_inventory: false,
    })),
    sales_channels: salesChannels,
    shipping_profile_id: shippingProfileId,
    metadata: opts.metadata ?? {},
  })

  const create = (suffix: string, opts = {}) =>
    createProductsWorkflow(container).run({ input: { products: [build(suffix, opts)] } })
  const setStatus = (id: string | undefined, status: string) =>
    updateProductsWorkflow(container).run({ input: { products: [{ id, status }] } })
  const attempt = async (fn: () => Promise<unknown>) => {
    try { await fn(); return null } catch (e) { return e }
  }

  try {
    // ---- 1. draft in a category that requires certification ----
    await setRule(A, ["OEKO-TEX"])
    await create("draft-plain")
    let row = await dbProduct(`${P}draft-plain`)
    log("1 draft product in a rule category is allowed", row?.status === "draft", "status=draft (SQL)", `status=${row?.status}`)

    // ---- 2. publish without certification ----
    const e2 = await attempt(() => setStatus(row?.id, "published"))
    log("2 publish without certification is rejected", isBlock(e2), "invalid_data + [publication-blocked]", e2 ? `${(e2 as any).type}: ${errText(e2).slice(0, 200)}` : "no error")
    row = await dbProduct(`${P}draft-plain`)
    log("2b rejected publish leaves status draft in the DB", row?.status === "draft", "status=draft (SQL)", `status=${row?.status}`)
    log("2c message names category path, certification and English line",
      !!e2 && errText(e2).includes(`${ROOT_A} > ${CHILD_A}`) && errText(e2).includes("OEKO-TEX") && errText(e2).includes("Publication blocked"),
      "contains path, OEKO-TEX, English line", errText(e2).slice(0, 300))

    // ---- 3. number without type ----
    await updateProductsWorkflow(container).run({ input: { products: [{ id: row?.id, metadata: { certification_number: "B2X-001" } }] } })
    const e3 = await attempt(() => setStatus(row?.id, "published"))
    log("3 certificate number without type is still rejected", isBlock(e3) && errText(e3).includes("certification_type"), "blocked, mentions certification_type", e3 ? `${(e3 as any).type}: ${errText(e3).slice(0, 200)}` : "no error")

    // ---- 4. complete certification, other spelling ----
    await updateProductsWorkflow(container).run({
      input: { products: [{ id: row?.id, metadata: { certification_number: "B2X-001", certification_type: "oeko tex" }, status: "published" }] },
    })
    row = await dbProduct(`${P}draft-plain`)
    log("4 matching type (lowercase, space) + number publishes", row?.status === "published", "status=published (SQL)", `status=${row?.status}`)

    // ---- 5. editing an already-published certified product ----
    const e5 = await attempt(() => updateProductsWorkflow(container).run({ input: { products: [{ id: row?.id, title: "B2X R6 draft-plain edited" }] } }))
    row = await dbProduct(`${P}draft-plain`)
    log("5 title edit on published+certified product is allowed", e5 === null && row?.title === "B2X R6 draft-plain edited", "no error, title changed", e5 ? errText(e5).slice(0, 200) : `title=${row?.title}`)

    // ---- 6. removing the certificate from a published product ----
    const e6 = await attempt(() => updateProductsWorkflow(container).run({ input: { products: [{ id: row?.id, metadata: { certification_type: "OEKO-TEX" } }] } }))
    row = await dbProduct(`${P}draft-plain`)
    log("6 dropping the certificate number on a published product is rejected", isBlock(e6), "invalid_data + [publication-blocked]", e6 ? errText(e6).slice(0, 200) : "no error")
    log("6b rollback keeps the stored certificate number", row?.metadata?.certification_number === "B2X-001", 'metadata.certification_number="B2X-001" (SQL)', `metadata=${JSON.stringify(row?.metadata)}`)

    // ---- 7. alternatives where only one type requires a file ----
    await setRule(A, [{ type: "OEKO-TEX", require_file: true }, { type: "CE", require_file: false }])
    await create("alt-ce", { metadata: { certification_type: "CE", certification_number: "CE-77" } })
    const alt = await dbProduct(`${P}alt-ce`)
    const e7 = await attempt(() => setStatus(alt?.id, "published"))
    const altAfter = await dbProduct(`${P}alt-ce`)
    log("7 CE (no file required) satisfies a category listing OEKO-TEX(file) or CE", e7 === null && altAfter?.status === "published",
      "published: any-one-of rules, file only demanded for the OEKO-TEX alternative",
      e7 ? `blocked: ${errText(e7).slice(0, 200)}` : `status=${altAfter?.status}`,
      e7 ? "possible false block: require_file of one alternative applied to a product certified under another" : undefined)

    // ---- 8. alternative that really needs the file ----
    await create("alt-oeko-nofile", { metadata: { certification_type: "OEKO-TEX", certification_number: "OK-1" } })
    const nofile = await dbProduct(`${P}alt-oeko-nofile`)
    const e8 = await attempt(() => setStatus(nofile?.id, "published"))
    log("8 OEKO-TEX alternative without a file URL is rejected", isBlock(e8) && errText(e8).includes("certification_file_url"), "blocked, mentions certification_file_url", e8 ? errText(e8).slice(0, 200) : "no error")
    await updateProductsWorkflow(container).run({ input: { products: [{ id: nofile?.id, metadata: { certification_type: "OEKO-TEX", certification_number: "OK-1", certification_file_url: "https://example.invalid/b2xr6/oeko.pdf" }, status: "published" }] } })
    const nofileAfter = await dbProduct(`${P}alt-oeko-nofile`)
    log("8b adding the file URL publishes it", nofileAfter?.status === "published", "status=published (SQL)", `status=${nofileAfter?.status}`)

    // ---- 9. direct create as published ----
    await setRule(A, ["OEKO-TEX"])
    const e9 = await attempt(() => create("create-published", { status: "published" }))
    const created = await dbProduct(`${P}create-published`)
    log("9 creating an already-published product without certificate is rejected", isBlock(e9), "invalid_data + [publication-blocked]", e9 ? errText(e9).slice(0, 200) : "no error")
    log("9b the rejected create leaves no row", created === undefined, "no product row (SQL)", created ? `row exists status=${created.status}` : "no row")

    // ---- 10. rule on the parent category ----
    await setRule(A, undefined)
    await setRule(RA, ["CE"])
    await create("parent-rule")
    const pr = await dbProduct(`${P}parent-rule`)
    const e10 = await attempt(() => setStatus(pr?.id, "published"))
    log("10 rule on the parent category blocks the child product", isBlock(e10), "invalid_data + [publication-blocked]", e10 ? errText(e10).slice(0, 200) : "no error")
    log("10b message names the parent category that carries the rule", !!e10 && errText(e10).includes(ROOT_A), `contains "${ROOT_A}"`, errText(e10).slice(0, 200))
    await setRule(RA, undefined)

    // ---- 11. moving a published product into a rule category ----
    await setRule(A, ["OEKO-TEX"])
    await create("move-in", { status: "published", categories: [{ id: B }] })
    const mi = await dbProduct(`${P}move-in`)
    log("11 precondition: published product in a category without rules", mi?.status === "published", "status=published (SQL)", `status=${mi?.status}`)
    const e11 = await attempt(() => updateProductsWorkflow(container).run({ input: { products: [{ id: mi?.id, categories: [{ id: A }] }] } }))
    const miCats = await dbCategoryIdsOf(mi?.id as string)
    log("11b adding a rule category to a published product is rejected", isBlock(e11), "invalid_data + [publication-blocked]", e11 ? errText(e11).slice(0, 200) : "no error")
    log("11c its categories are unchanged after the rejection", miCats.join(",") === CHILD_B, `only "${CHILD_B}" (SQL)`, `categories=${miCats.join(",")}`)

    // ---- 12. moving a draft out of a rule category, then publishing ----
    await create("move-out", { categories: [{ id: A }] })
    const mo = await dbProduct(`${P}move-out`)
    await updateProductsWorkflow(container).run({ input: { products: [{ id: mo?.id, categories: [{ id: B }] }] } })
    const e12 = await attempt(() => setStatus(mo?.id, "published"))
    const moAfter = await dbProduct(`${P}move-out`)
    log("12 a draft moved out of the rule category publishes", e12 === null && moAfter?.status === "published", "status=published (SQL)", e12 ? errText(e12).slice(0, 200) : `status=${moAfter?.status}`)

    // ---- 13. batch entry (what the CSV import and admin bulk actions use) ----
    await create("batch-publish")
    const bp = await dbProduct(`${P}batch-publish`)
    const e13 = await attempt(() => batchProductsWorkflow(container).run({ input: { update: [{ id: bp?.id, status: "published" }] } }))
    const bpAfter = await dbProduct(`${P}batch-publish`)
    log("13 batch publication without a certificate is rejected", isBlock(e13), "invalid_data + [publication-blocked]", e13 ? errText(e13).slice(0, 200) : "no error")
    log("13b batch rejection leaves status draft", bpAfter?.status === "draft", "status=draft (SQL)", `status=${bpAfter?.status}`)

    // ---- 14. legacy published product, rule added later, plain edit ----
    await setRule(B, undefined)
    await create("legacy", { status: "published", categories: [{ id: B }] })
    const legacy = await dbProduct(`${P}legacy`)
    await setRule(B, ["OEKO-TEX"])
    const e14 = await attempt(() => updateProductsWorkflow(container).run({ input: { products: [{ id: legacy?.id, title: "B2X R6 legacy renamed" }] } }))
    const legacyAfter = await dbProduct(`${P}legacy`)
    log("14 a plain edit of an already-published product whose category gained a rule later",
      e14 === null, "no error (documented: descriptions/prices are not affected)",
      e14 ? `blocked: ${errText(e14).slice(0, 200)}` : `title=${legacyAfter?.title}`,
      e14 ? "side effect: legacy published products become uneditable until certified" : undefined)
    await setRule(B, undefined)
  } finally {
    await setRule(A, undefined).catch(() => void 0)
    await setRule(B, undefined).catch(() => void 0)
    await setRule(RA, undefined).catch(() => void 0)
    // restore any leftover metadata of pre-existing categories
    for (const [id, metadata] of metadataStart) {
      if (!createdCats.includes(id)) {
        await productService.updateProductCategories(id, { metadata }).catch(() => void 0)
      }
    }
    const { data: all } = await query.graph({ entity: "product", fields: ["id", "handle"] })
    const ids = (all as { id: string; handle: string }[]).filter((p) => p.handle?.startsWith(P)).map((p) => p.id)
    if (ids.length) await deleteProductsWorkflow(container).run({ input: { ids } })
    console.info(`R6X cleanup: deleted ${ids.length} sample products`)
    for (const id of [...createdCats].reverse()) {
      await productService.deleteProductCategories(id).catch(() => void 0)
    }
  }

  const after = await counts()
  console.info("R6X after " + JSON.stringify(after))
  const summary = { baseline: before, after, total: results.length, failed: results.filter((r) => !r.ok).length, results }
  const out = process.env.B2R6X_OUT
  if (out) fs.writeFileSync(out, JSON.stringify(summary, null, 2), "utf8")
  console.info("R6X_SUMMARY " + JSON.stringify({ total: summary.total, failed: summary.failed, baseline: before, after }))
  if (summary.failed) {
    console.error("R6X FAILURES: " + results.filter((r) => !r.ok).map((r) => r.label).join("; "))
    process.exitCode = 1
  }
}
