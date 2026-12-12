const BASE = process.env.B2X2_DBG_URL
const a = await fetch(BASE + "/auth/user/emailpass", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "b2x2-recheck@example.invalid", password: process.env.B2X2_PASSWORD }) })
const { token } = await a.json()
const cats = await (await fetch(BASE + "/admin/product-categories?q=B2X2&limit=10", { headers: { authorization: "Bearer " + token } })).json()
const mixed = cats.product_categories.find((c) => c.name === "B2X2 Mixed Rule").id
const ch = (await (await fetch(BASE + "/admin/sales-channels?limit=1", { headers: { authorization: "Bearer " + token } })).json()).sales_channels[0].id
const sp = (await (await fetch(BASE + "/admin/shipping-profiles?limit=1", { headers: { authorization: "Bearer " + token } })).json()).shipping_profiles[0].id
const body = { title: "B2X2 sample b2x2-ce-no-file", handle: "b2x2-ce-no-file", status: "draft", categories: [{ id: mixed }], options: [{ title: "Size", values: ["M"] }], variants: [{ title: "b2x2-ce-no-file M", sku: "B2X2-CE-NO-FILE-M", options: { Size: "M" }, prices: [{ amount: 10, currency_code: "usd" }], manage_inventory: false }], sales_channels: [{ id: ch }], shipping_profile_id: sp, metadata: { certification_type: "CE", certification_number: "B2X2-CE-1" } }
const r = await fetch(BASE + "/admin/products", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify(body) })
console.log("STATUS", r.status)
console.log(await r.text())
