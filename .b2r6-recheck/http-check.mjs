/**
 * B2 / R-6 independent recheck: real Admin API entry points + native product import.
 * Run: node C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\http-check.mjs
 */
import fs from "node:fs"

const PORT = process.env.B2X_PORT || "9000"
const BASE = `http://localhost:${PORT}`
const OUT = process.env.B2X_OUT || ""
const EMAIL = "b2xr6-recheck@example.invalid"
const PASSWORD = "B2xR6-Recheck-2026"
const CAT = "B2X HTTP Recheck"
const P = "b2xr6-http-"

const results = []
const log = (label, ok, expected, actual, note) => {
  results.push({ label, ok, expected, actual, note })
  console.info(`R6H ${ok ? "PASS" : "FAIL"} ${label}\n   expected: ${expected}\n   actual:   ${actual}`)
}

let token = null
const api = async (path, opts = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
  })
  const text = await res.text()
  let body = text
  try { body = JSON.parse(text) } catch {}
  return { status: res.status, body }
}

const main = async () => {
  const auth = await fetch(`${BASE}/auth/user/emailpass`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  })
  const authBody = await auth.json().catch(() => ({}))
  token = authBody.token
  log("H0 admin sign-in through the auth API works", auth.status === 200 && !!token, "200 + token", `${auth.status} token=${token ? "yes" : "no"}`)
  if (!token) throw new Error("no admin token")

  const channels = await api("/admin/sales-channels?limit=1")
  const profiles = await api("/admin/shipping-profiles?limit=1")
  const salesChannelId = channels.body?.sales_channels?.[0]?.id
  const profileId = profiles.body?.shipping_profiles?.[0]?.id
  console.info(`channel=${salesChannelId} profile=${profileId}`)

  // clean any leftovers from an earlier attempt
  const leftover = await api(`/admin/products?handle=${P}published-blocked&limit=5`)
  for (const p of leftover.body?.products ?? []) await api(`/admin/products/${p.id}`, { method: "DELETE" })

  const existingCats = await api(`/admin/product-categories?q=${encodeURIComponent(CAT)}&limit=20`)
  let catId = (existingCats.body?.product_categories ?? []).find((c) => c.name === CAT)?.id
  if (!catId) {
    const created = await api("/admin/product-categories", { method: "POST", body: JSON.stringify({ name: CAT, is_active: true, is_internal: false }) })
    catId = created.body?.product_category?.id
    log("H1 admin can create the sample category", created.status === 200 && !!catId, "200", `${created.status} id=${catId}`)
  }
  const rule = await api(`/admin/product-categories/${catId}`, { method: "POST", body: JSON.stringify({ metadata: { required_certifications: ["OEKO-TEX"] } }) })
  log("H2 required_certifications can be set through the admin API", rule.status === 200 && JSON.stringify(rule.body?.product_category?.metadata ?? {}).includes("OEKO-TEX"),
    "200 + metadata stored", `${rule.status} metadata=${JSON.stringify(rule.body?.product_category?.metadata)}`)

  const productBody = (extra = {}) => ({
    title: "B2X HTTP sample",
    handle: `${P}published-blocked`,
    status: "published",
    categories: [{ id: catId }],
    options: [{ title: "Size", values: ["M"] }],
    variants: [{ title: "B2X HTTP sample M", sku: `B2XR6-HTTP-M`, options: { Size: "M" }, prices: [{ amount: 10, currency_code: "usd" }], manage_inventory: false }],
    sales_channels: [{ id: salesChannelId }],
    shipping_profile_id: profileId,
    ...extra,
  })

  // H3 direct create as published, no certificate
  const h3 = await api("/admin/products", { method: "POST", body: JSON.stringify(productBody()) })
  log("H3 POST /admin/products as published without certificate is rejected",
    h3.status === 400 && JSON.stringify(h3.body).includes("publication-blocked"), "400 + [publication-blocked]", `${h3.status} ${JSON.stringify(h3.body).slice(0, 220)}`)
  const h3b = await api(`/admin/products?handle=${P}published-blocked&limit=5`)
  log("H3b the rejected create wrote nothing", (h3b.body?.products ?? []).length === 0, "0 products with the handle", `${(h3b.body?.products ?? []).length} products`)

  // H4 draft, then publish through the same endpoint the admin UI uses
  const h4 = await api("/admin/products", { method: "POST", body: JSON.stringify(productBody({ status: "draft" })) })
  const pid = h4.body?.product?.id
  log("H4 POST /admin/products as draft is allowed", h4.status === 200 && h4.body?.product?.status === "draft", "200 + status=draft", `${h4.status} status=${h4.body?.product?.status}`)
  const h5 = await api(`/admin/products/${pid}`, { method: "POST", body: JSON.stringify({ status: "published" }) })
  log("H5 publishing it through POST /admin/products/:id is rejected", h5.status === 400 && JSON.stringify(h5.body).includes("publication-blocked"),
    "400 + [publication-blocked]", `${h5.status} ${JSON.stringify(h5.body).slice(0, 220)}`)
  const h5b = await api(`/admin/products/${pid}?fields=id,status,metadata,handle`)
  log("H5b the product is still a draft after the rejection", h5b.body?.product?.status === "draft", "status=draft", `status=${h5b.body?.product?.status}`)

  // H6 publish with a certificate in metadata
  const h6 = await api(`/admin/products/${pid}`, {
    method: "POST",
    body: JSON.stringify({ status: "published", metadata: { certification_type: "OEKO-TEX", certification_number: "B2XR6-HTTP-1" } }),
  })
  const h6b = await api(`/admin/products/${pid}?fields=id,status,metadata`)
  log("H6 publish with type + number succeeds", h6.status === 200 && h6b.body?.product?.status === "published", "200 + status=published", `${h6.status} status=${h6b.body?.product?.status} metadata=${JSON.stringify(h6b.body?.product?.metadata)}`)

  // H7 admin batch endpoint
  const batchDraft = await api("/admin/products", { method: "POST", body: JSON.stringify(productBody({ status: "draft", handle: `${P}batch`, variants: [{ title: "B2X HTTP batch M", sku: "B2XR6-HTTP-BATCH-M", options: { Size: "M" }, prices: [{ amount: 10, currency_code: "usd" }], manage_inventory: false }] })) })
  const batchId = batchDraft.body?.product?.id
  const h7 = await api("/admin/products/batch", { method: "POST", body: JSON.stringify({ update: [{ id: batchId, status: "published" }] }) })
  const h7b = await api(`/admin/products/${batchId}?fields=id,status`)
  log("H7 POST /admin/products/batch publication is rejected", h7.status === 400 && JSON.stringify(h7.body).includes("publication-blocked"),
    "400 + [publication-blocked]", `${h7.status} ${JSON.stringify(h7.body).slice(0, 200)}`)
  log("H7b batch rejection leaves status draft", h7b.body?.product?.status === "draft", "status=draft", `status=${h7b.body?.product?.status}`)

  // H8 adding the rule category to a published product through the API
  const plainCat = await api("/admin/product-categories", { method: "POST", body: JSON.stringify({ name: "B2X HTTP Plain", is_active: true, is_internal: false }) })
  const plainId = plainCat.body?.product_category?.id
  const pubPlain = await api("/admin/products", {
    method: "POST",
    body: JSON.stringify(productBody({
      handle: `${P}move`,
      categories: [{ id: plainId }],
      variants: [{ title: "B2X HTTP move M", sku: "B2XR6-HTTP-MOVE-M", options: { Size: "M" }, prices: [{ amount: 10, currency_code: "usd" }], manage_inventory: false }],
    })),
  })
  const moveId = pubPlain.body?.product?.id
  log("H8 precondition: published product in a category without rules", pubPlain.status === 200 && pubPlain.body?.product?.status === "published", "200 + published", `${pubPlain.status} status=${pubPlain.body?.product?.status}`)
  const h9 = await api(`/admin/products/${moveId}`, { method: "POST", body: JSON.stringify({ categories: [{ id: catId }] }) })
  log("H9 moving it into the rule category is rejected", h9.status === 400 && JSON.stringify(h9.body).includes("publication-blocked"), "400 + [publication-blocked]", `${h9.status} ${JSON.stringify(h9.body).slice(0, 200)}`)
  const afterMove = await api(`/admin/products/${moveId}?fields=id,status,categories.id,categories.name`)
  const names = (afterMove.body?.product?.categories ?? []).map((c) => c.name)
  log("H9b the rejected move left the product in its old category", names.length === 1 && names[0] === "B2X HTTP Plain", 'categories=["B2X HTTP Plain"]', `categories=${JSON.stringify(names)}`,
    names.includes(CAT) ? "partial write through the Admin API too: product is now published in a rule category without a certificate" : undefined)

  // H10 native product import (deprecated multipart route, the one used by /admin/products/import)
  const csvHeader = "Product Handle,Product Title,Product Status,Product Category 1,Product Metadata,Variant SKU,Variant Option 1 Name,Variant Option 1 Value,Variant Price USD,Shipping Profile Id\n"
  const csvPublished = csvHeader + `${P}import-pub,B2X Import Published,published,${catId},"{""certification_type"":""OEKO-TEX"",""certification_number"":""IMP-1""}",B2XR6-IMP-PUB-M,Size,M,10,${profileId}\n`
  const csvDraft = csvHeader + `${P}import-draft,B2X Import Draft,draft,${catId},,B2XR6-IMP-DRAFT-M,Size,M,10,${profileId}\n`
  const importCsv = async (name, content) => {
    const fd = new FormData()
    fd.append("file", new Blob([content], { type: "text/csv" }), name)
    const res = await fetch(`${BASE}/admin/products/import`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: fd })
    const text = await res.text()
    let body = text
    try { body = JSON.parse(text) } catch {}
    return { status: res.status, body }
  }
  const imp1 = await importCsv("b2xr6-import-published.csv", csvPublished)
  log("H10 the native import route accepts the workbook", imp1.status === 202 && !!imp1.body?.transaction_id, "202 + transaction_id", `${imp1.status} ${JSON.stringify(imp1.body).slice(0, 200)}`)
  if (imp1.body?.transaction_id) {
    const conf = await api(`/admin/products/import/${imp1.body.transaction_id}/confirm`, { method: "POST", body: JSON.stringify({}) })
    console.info(`confirm published-import: ${conf.status}`)
    await new Promise((r) => setTimeout(r, 9000))
    const check = await api(`/admin/products?handle=${P}import-pub&limit=5`)
    const notes = await api("/admin/notifications?limit=10")
    const titles = (notes.body?.notifications ?? []).map((n) => `${n.data?.title ?? ""}: ${n.data?.description ?? ""}`)
    log("H11 a published row imported with certification metadata is refused by the gate",
      (check.body?.products ?? []).length === 0, "0 products created for the published row", `${(check.body?.products ?? []).length} products`)
    log("H11b the admin sees a failed-import notification",
      titles.some((t) => /Failed to import products from file b2xr6-import-published\.csv/.test(t)), "notification names the failed file",
      JSON.stringify(titles).slice(0, 300))
  }
  const imp2 = await importCsv("b2xr6-import-draft.csv", csvDraft)
  if (imp2.body?.transaction_id) {
    await api(`/admin/products/import/${imp2.body.transaction_id}/confirm`, { method: "POST", body: JSON.stringify({}) })
    await new Promise((r) => setTimeout(r, 9000))
    const check2 = await api(`/admin/products?handle=${P}import-draft&limit=5`)
    log("H12 control: the same import route creates the draft row", (check2.body?.products ?? []).length === 1, "1 product created", `${(check2.body?.products ?? []).length} products`)
  }

  // cleanup: delete sample products and the two sample categories
  const all = await api(`/admin/products?handle=${P}&limit=50`)
  console.info(`cleanup: ${(all.body?.products ?? []).length} sample products`)
  for (const p of all.body?.products ?? []) await api(`/admin/products/${p.id}`, { method: "DELETE" })
  for (const id of [catId, plainId]) if (id) await api(`/admin/product-categories/${id}`, { method: "DELETE" })

  const failed = results.filter((r) => !r.ok).length
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ base: BASE, total: results.length, failed, results }, null, 2), "utf8")
  console.info(`R6H_SUMMARY ${JSON.stringify({ total: results.length, failed })}`)
  if (failed) process.exitCode = 1
}

main().catch((e) => { console.error("R6H ERROR " + (e?.stack || e)); process.exitCode = 2 })
