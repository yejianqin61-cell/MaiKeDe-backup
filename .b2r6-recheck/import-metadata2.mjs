/**
 * B2 / R-6 recheck: does the native import store a Product Metadata cell at all?
 * Same file shape, category WITHOUT a certification rule.
 * node C:\...\.b2r6-recheck\import-metadata2.mjs
 */
import fs from "node:fs"

const BASE = process.env.B2X_BASE || "http://localhost:9100"
const OUT = process.env.B2X_OUT || ""
const EMAIL = "b2xr6-recheck@example.invalid"
const PASSWORD = "B2xR6-Recheck-2026"
const results = []
const log = (label, ok, expected, actual) => {
  results.push({ label, ok, expected, actual })
  console.info(`R6J ${ok ? "PASS" : "FAIL"} ${label}\n   expected: ${expected}\n   actual:   ${actual}`)
}
let token = ""
const api = async (path, opts = {}) => {
  const res = await fetch(`${BASE}${path}`, { ...opts, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) } })
  const text = await res.text()
  let body = text
  try { body = JSON.parse(text) } catch {}
  return { status: res.status, body }
}
const csvEscape = (v) => `"${String(v).replace(/"/g, '""')}"`

const main = async () => {
  const auth = await fetch(`${BASE}/auth/user/emailpass`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) })
  token = (await auth.json()).token
  const stamp = Date.now().toString(36)
  const cat = (await api("/admin/product-categories", { method: "POST", body: JSON.stringify({ name: `B2X Meta Plain ${stamp}`, is_active: true, is_internal: false }) })).body.product_category.id
  const handle = `b2xr6-metaplain-${stamp}`
  const metadata = JSON.stringify({ certification_type: "OEKO-TEX", certification_number: `META-${stamp}` })
  const header = "Product Handle,Product Title,Product Description,Product Status,Product Metadata,Product Category 1,Product Category 2,Variant Title,Variant SKU,Variant Option 1 Name,Variant Option 1 Value,Variant Price USD"
  const row = `${handle},B2X MetaPlain,meta import.,published,${csvEscape(metadata)},${cat},,B2X MetaPlain M,B2XR6-METAP-${stamp}-M,Size,M,10`
  const csv = `${header}\n${row}\n`
  const fd = new FormData()
  fd.append("file", new Blob([csv], { type: "text/csv" }), "b2xr6-metaplain.csv")
  const res = await fetch(`${BASE}/admin/products/import`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: fd })
  const text = await res.text()
  const tid = text.match(/"transaction_id"\s*:\s*"([^"]+)"/)?.[1]
  if (tid) {
    await fetch(`${BASE}/admin/products/import/${tid}/confirm`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" })
    await new Promise((r) => setTimeout(r, 12000))
    const found = await api(`/admin/products?handle=${handle}&limit=5&fields=id,status,metadata`)
    const product = found.body?.products?.[0]
    log("J1 published row with a Product Metadata cell imports into a rule-free category", !!product, "1 product", `${found.body?.count ?? 0} products`)
    if (product) {
      const detail = (await api(`/admin/products/${product.id}?fields=id,status,metadata`)).body.product
      log("J2 the Product Metadata cell ends up in the product metadata", !!detail?.metadata,
        "metadata stored as an object", `metadata=${JSON.stringify(detail?.metadata)} type=${typeof detail?.metadata}`)
      await api(`/admin/products/${product.id}`, { method: "DELETE" })
    }
    const notes = await api("/admin/notifications?limit=1")
    console.info("latest notification: " + ((notes.body?.notifications ?? [])[0]?.data?.description ?? "none"))
  }
  await api(`/admin/product-categories/${cat}`, { method: "DELETE" })
  const failed = results.filter((r) => !r.ok).length
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ total: results.length, failed, results }, null, 2), "utf8")
  console.info(`R6J_SUMMARY ${JSON.stringify({ total: results.length, failed })}`)
}
main().catch((e) => { console.error("R6J ERROR " + e); process.exitCode = 2 })
