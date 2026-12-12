const BASE = "http://localhost:9100"
const auth = await fetch(`${BASE}/auth/user/emailpass`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "b2xr6-recheck@example.invalid", password: "B2xR6-Recheck-2026" }) })
const { token } = await auth.json()
const call = async (path, body) => {
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
  return { status: res.status, text: await res.text() }
}
const stamp = Date.now().toString(36)
const fields = "id,title,status,handle,categories.id,categories.name,variants.id,*variants.calculated_price,*variants.inventory_quantity"
const a = await call(`/admin/products?fields=${fields}`, { status: "draft", title: `B2X UI debug ${stamp}`, handle: `b2xr6-ui-debug-${stamp}` })
console.log("create with product-page fields:", a.status, a.text.slice(0, 400))
const b = await call(`/admin/products?fields=id,title,status,handle`, { status: "draft", title: `B2X UI debug2 ${stamp}`, handle: `b2xr6-ui-debug2-${stamp}` })
console.log("create with plain fields:", b.status, b.text.slice(0, 400))
for (const h of [`b2xr6-ui-debug-${stamp}`, `b2xr6-ui-debug2-${stamp}`]) {
  const r = await fetch(`${BASE}/admin/products?handle=${h}&limit=5`, { headers: { authorization: `Bearer ${token}` } })
  const j = await r.json()
  for (const p of j.products ?? []) await fetch(`${BASE}/admin/products/${p.id}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } })
}
console.log("cleanup done")
