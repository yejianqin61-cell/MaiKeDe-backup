/**
 * B2 / R-6 recheck: Admin UI entry as the admin bundle issues it
 * (POST /admin/products with a ?fields= projection like the product page).
 * node C:\...\.b2r6-recheck\admin-ui-path.mjs
 */
import fs from "node:fs"

const BASE = process.env.B2X_BASE || "http://localhost:9100"
const OUT = process.env.B2X_OUT || ""
const EMAIL = "b2xr6-recheck@example.invalid"
const PASSWORD = "B2xR6-Recheck-2026"
const results = []
const log = (label, ok, expected, actual) => {
  results.push({ label, ok, expected, actual })
  console.info(`R6U ${ok ? "PASS" : "FAIL"} ${label}\n   expected: ${expected}\n   actual:   ${actual}`)
}
let token = ""
const api = async (path, opts = {}) => {
  const res = await fetch(`${BASE}${path}`, { ...opts, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) } })
  const text = await res.text()
  let body = text
  try { body = JSON.parse(text) } catch {}
  return { status: res.status, body }
}
const FIELDS = "id,title,status,handle,categories.id,categories.name,variants.id,variants.title"

const main = async () => {
  const auth = await fetch(`${BASE}/auth/user/emailpass`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) })
  token = (await auth.json()).token
  if (!token) throw new Error("no token")
  const stamp = Date.now().toString(36)
  const ruleCat = (await api("/admin/product-categories", { method: "POST", body: JSON.stringify({ name: `B2X UI Rule ${stamp}`, is_active: true, is_internal: false }) })).body.product_category.id
  const plainCat = (await api("/admin/product-categories", { method: "POST", body: JSON.stringify({ name: `B2X UI Plain ${stamp}`, is_active: true, is_internal: false }) })).body.product_category.id
  await api(`/admin/product-categories/${ruleCat}`, { method: "POST", body: JSON.stringify({ metadata: { required_certifications: ["OEKO-TEX"] } }) })

  const handle = `b2xr6-ui-${stamp}`
  const created = await api(`/admin/products?fields=${FIELDS}`, {
    method: "POST",
    body: JSON.stringify({
      status: "draft",
      title: `B2X UI ${stamp}`,
      handle,
      categories: [{ id: plainCat }],
      options: [{ title: "Size", values: ["M"] }],
      variants: [{ title: `B2X UI ${stamp} M`, sku: `B2XR6-UI-${stamp}-M`, options: { Size: "M" }, prices: [{ amount: 10, currency_code: "usd" }], manage_inventory: false }],
    }),
  })
  const id = created.body?.product?.id
  log("U1 the admin product-page create call works", created.status === 200 && !!id, "200 + product id", `${created.status} ${JSON.stringify(created.body).slice(0, 200)}`)
  if (!id) return

  const save = await api(`/admin/products/${id}?fields=${FIELDS}`, {
    method: "POST",
    body: JSON.stringify({ status: "published", categories: [{ id: ruleCat }] }),
  })
  log("U2 saving the product page as published in the rule category is rejected", save.status === 400 && JSON.stringify(save.body).includes("publication-blocked"),
    "400 + [publication-blocked]", `${save.status} ${JSON.stringify(save.body).slice(0, 220)}`)
  const after = (await api(`/admin/products/${id}?fields=id,status,categories.id,categories.name`)).body.product
  log("U3 after the failed save the product is still a draft in its old category",
    after.status === "draft" && after.categories.length === 1 && after.categories[0].id === plainCat,
    `status=draft, category=${plainCat}`, `status=${after.status} categories=${after.categories.map((c) => c.name).join(",")}`)

  const withCert = await api(`/admin/products/${id}?fields=${FIELDS}`, {
    method: "POST",
    body: JSON.stringify({ status: "published", categories: [{ id: ruleCat }], metadata: { certification_type: "OEKO-TEX", certification_number: `UI-${stamp}` } }),
  })
  log("U4 saving again with the certificate filled in publishes and files the product",
    withCert.status === 200 && withCert.body?.product?.status === "published" && (withCert.body?.product?.categories ?? []).some((c) => c.id === ruleCat),
    "200 + published + category moved", `${withCert.status} status=${withCert.body?.product?.status} categories=${(withCert.body?.product?.categories ?? []).map((c) => c.name).join(",")}`)

  await api(`/admin/products/${id}`, { method: "DELETE" })
  for (const c of [ruleCat, plainCat]) await api(`/admin/product-categories/${c}`, { method: "DELETE" })
  const failed = results.filter((r) => !r.ok).length
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ total: results.length, failed, results }, null, 2), "utf8")
  console.info(`R6U_SUMMARY ${JSON.stringify({ total: results.length, failed })}`)
  if (failed) process.exitCode = 1
}
main().catch((e) => { console.error("R6U ERROR " + e); process.exitCode = 2 })
