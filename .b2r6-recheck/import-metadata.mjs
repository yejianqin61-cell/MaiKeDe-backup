/**
 * B2 / R-6 recheck: can the native import carry certification metadata?
 * node C:\...\.b2r6-recheck\import-metadata.mjs
 */
import fs from "node:fs"

const BASE = process.env.B2X_BASE || "http://localhost:9100"
const OUT = process.env.B2X_OUT || ""
const EMAIL = "b2xr6-recheck@example.invalid"
const PASSWORD = "B2xR6-Recheck-2026"
const results = []
const log = (label, ok, expected, actual) => {
  results.push({ label, ok, expected, actual })
  console.info(`R6I ${ok ? "PASS" : "FAIL"} ${label}\n   expected: ${expected}\n   actual:   ${actual}`)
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
  const cat = (await api("/admin/product-categories", { method: "POST", body: JSON.stringify({ name: `B2X Meta Rule ${stamp}`, is_active: true, is_internal: false }) })).body.product_category.id
  await api(`/admin/product-categories/${cat}`, { method: "POST", body: JSON.stringify({ metadata: { required_certifications: ["OEKO-TEX"] } }) })

  const handle = `b2xr6-meta-${stamp}`
  const metadata = JSON.stringify({ certification_type: "OEKO-TEX", certification_number: `META-${stamp}` })
  const header = "Product Handle,Product Title,Product Description,Product Status,Product Metadata,Product Category 1,Product Category 2,Variant Title,Variant SKU,Variant Option 1 Name,Variant Option 1 Value,Variant Price USD"
  const row = `${handle},B2X Meta,meta import.,published,${csvEscape(metadata)},${cat},,B2X Meta M,B2XR6-META-${stamp}-M,Size,M,10`
  const csv = `${header}\n${row}\n`
  const fd = new FormData()
  fd.append("file", new Blob([csv], { type: "text/csv" }), "b2xr6-meta.csv")
  const res = await fetch(`${BASE}/admin/products/import`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: fd })
  const impText = await res.text()
  log("I1 the import accepts a file whose Product Metadata cell holds the certificate", res.status === 202, "202", `${res.status} ${impText.slice(0, 220)}`)
  const tid = impText.match(/"transaction_id"\s*:\s*"([^"]+)"/)?.[1]
  if (tid) {
    const conf = await fetch(`${BASE}/admin/products/import/${tid}/confirm`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" })
    console.info("confirm " + conf.status)
    await new Promise((r) => setTimeout(r, 12000))
    const found = await api(`/admin/products?handle=${handle}&limit=5`)
    const product = found.body?.products?.[0]
    log("I2 a published row carrying certification metadata is imported", !!product, "1 product created",
      `${found.body?.count ?? 0} products`)
    if (product) {
      const detail = (await api(`/admin/products/${product.id}?fields=id,status,metadata`)).body.product
      log("I3 the certification metadata survived the import", JSON.stringify(detail?.metadata ?? {}).includes("certification_number"),
        "metadata.certification_number stored", JSON.stringify(detail?.metadata))
      await api(`/admin/products/${product.id}`, { method: "DELETE" })
    }
    const notes = await api("/admin/notifications?limit=1")
    console.info("latest notification: " + ((notes.body?.notifications ?? [])[0]?.data?.description ?? "none"))
  }
  await api(`/admin/product-categories/${cat}`, { method: "DELETE" })
  const failed = results.filter((r) => !r.ok).length
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ total: results.length, failed, results }, null, 2), "utf8")
  console.info(`R6I_SUMMARY ${JSON.stringify({ total: results.length, failed })}`)
  if (failed) process.exitCode = 1
}
main().catch((e) => { console.error("R6I ERROR " + e); process.exitCode = 2 })
