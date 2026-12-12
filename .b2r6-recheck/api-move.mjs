/**
 * B2 / R-6 recheck: category move through the real Admin API, repeated.
 * node C:\...\.b2r6-recheck\api-move.mjs
 */
import fs from "node:fs"

const BASE = process.env.B2X_BASE || "http://localhost:9100"
const OUT = process.env.B2X_OUT || ""
const EMAIL = "b2xr6-recheck@example.invalid"
const PASSWORD = "B2xR6-Recheck-2026"

const results = []
const log = (label, ok, expected, actual) => {
  results.push({ label, ok, expected, actual })
  console.info(`R6M ${ok ? "PASS" : "FAIL"} ${label}\n   expected: ${expected}\n   actual:   ${actual}`)
}

let token = ""
const api = async (path, opts = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) },
  })
  const text = await res.text()
  let body = text
  try { body = JSON.parse(text) } catch {}
  return { status: res.status, body }
}

const main = async () => {
  const auth = await fetch(`${BASE}/auth/user/emailpass`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) })
  const authBody = await auth.json()
  token = authBody.token
  if (!token) throw new Error("no token")

  const stamp = Date.now().toString(36)
  const ruleCat = (await api("/admin/product-categories", { method: "POST", body: JSON.stringify({ name: `B2X Move Rule ${stamp}`, is_active: true, is_internal: false }) })).body.product_category.id
  const plainCat = (await api("/admin/product-categories", { method: "POST", body: JSON.stringify({ name: `B2X Move Plain ${stamp}`, is_active: true, is_internal: false }) })).body.product_category.id
  await api(`/admin/product-categories/${ruleCat}`, { method: "POST", body: JSON.stringify({ metadata: { required_certifications: ["OEKO-TEX"] } }) })
  const verified = await api(`/admin/product-categories/${ruleCat}`)
  log("M0 the rule category really carries required_certifications", JSON.stringify(verified.body?.product_category?.metadata ?? {}).includes("OEKO-TEX"),
    "metadata has required_certifications", JSON.stringify(verified.body?.product_category?.metadata))

  const mk = (handle) => JSON.stringify({
    title: `B2X Move ${handle}`,
    handle,
    status: "published",
    categories: [{ id: plainCat }],
    options: [{ title: "Size", values: ["M"] }],
    variants: [{ title: `${handle} M`, sku: `${handle}-M`.toUpperCase(), options: { Size: "M" }, prices: [{ amount: 10, currency_code: "usd" }], manage_inventory: false }],
  })

  for (let i = 1; i <= 3; i++) {
    const handle = `b2xr6-mv-${stamp}-${i}`
    const created = await api("/admin/products", { method: "POST", body: mk(handle) })
    const id = created.body?.product?.id
    if (!id) { log(`M${i} create`, false, "200", `${created.status} ${JSON.stringify(created.body).slice(0, 160)}`); continue }
    const before = (await api(`/admin/products/${id}?fields=id,status,categories.name`)).body.product
    const moved = await api(`/admin/products/${id}`, { method: "POST", body: JSON.stringify({ categories: [{ id: ruleCat }] }) })
    const after = (await api(`/admin/products/${id}?fields=id,status,categories.name`)).body.product
    log(`M${i} moving a published product into the rule category is rejected`,
      moved.status === 400 && JSON.stringify(moved.body).includes("publication-blocked"), "400 + [publication-blocked]",
      `${moved.status} ${JSON.stringify(moved.body).slice(0, 140)}`)
    log(`M${i} the rejected move still leaves the product in its previous category`,
      after.categories.length === 1 && after.categories[0].name === before.categories[0].name,
      `categories stay [${before.categories.map((c) => c.name).join(",")}]`,
      `before=[${before.categories.map((c) => c.name).join(",")}] after=[${after.categories.map((c) => c.name).join(",")}] status=${after.status}`)
    await api(`/admin/products/${id}`, { method: "DELETE" })
  }

  for (const id of [ruleCat, plainCat]) await api(`/admin/product-categories/${id}`, { method: "DELETE" })

  const failed = results.filter((r) => !r.ok).length
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ total: results.length, failed, results }, null, 2), "utf8")
  console.info(`R6M_SUMMARY ${JSON.stringify({ total: results.length, failed })}`)
  if (failed) process.exitCode = 1
}

main().catch((e) => { console.error("R6M ERROR " + e); process.exitCode = 2 })
