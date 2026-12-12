/**
 * B2 / R-6 INDEPENDENT recheck at HEAD c743b22 (maikede-test). Corrected run 3: prefix cleanup + JSON metadata in the import CSV.
 * Samples use their own b2x2 prefix and stay in place for a direct DB read.
 * Run: node .b2x2-scratch\b2x2-api2.mjs <base> <outJson>
 */
import fs from "node:fs"

const BASE = process.argv[2] || "http://127.0.0.1:9300"
const OUT = process.argv[3] || ""
const EMAIL = "b2x2-recheck@example.invalid"
const PASSWORD = process.env.B2X2_PASSWORD
const CAT = {
  mixed: "B2X2 Mixed Rule",
  strict: "B2X2 Strict Rule",
  plain: "B2X2 Plain",
}
const results = []
const log = (label, ok, expected, actual) => {
  results.push({ label, ok, expected, actual })
  console.info(`${ok ? "PASS" : "FAIL"} ${label}\n   expected: ${expected}\n   actual:   ${String(actual).slice(0, 400)}`)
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
  if (!PASSWORD) throw new Error("B2X2_PASSWORD missing")
  const auth = await fetch(`${BASE}/auth/user/emailpass`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  })
  const authBody = await auth.json().catch(() => ({}))
  token = authBody?.token ?? null
  log("H0 real Admin API sign-in (dev admin user)", auth.status === 200 && !!token, "200 + token", `${auth.status} token=${token ? "yes" : "no"}`)
  if (!token) throw new Error("no admin token")

  const channel = (await api("/admin/sales-channels?limit=1")).body?.sales_channels?.[0]?.id
  const profile = (await api("/admin/shipping-profiles?limit=1")).body?.shipping_profiles?.[0]?.id

  // ---- start from a clean slate: remove this run's own earlier samples ----
  // list every product page and match the b2x2- prefix: ?handle= only matches exact handles
  const staleProducts = []
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = await api(`/admin/products?limit=100&offset=${offset}`)
    const rows = page.body?.products ?? []
    staleProducts.push(...rows.filter((x) => String(x.handle ?? "").startsWith("b2x2-")))
    if (rows.length < 100) break
  }
  for (const s of staleProducts) await api(`/admin/products/${s.id}`, { method: "DELETE" })
  let leftover = 0
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = await api(`/admin/products?limit=100&offset=${offset}`)
    const rows = page.body?.products ?? []
    leftover += rows.filter((x) => String(x.handle ?? "").startsWith("b2x2-")).length
    if (rows.length < 100) break
  }
  log("P1 cleanup leaves no b2x2- product behind", leftover === 0, "0 products", `${leftover} products`)
  const staleCats = (await api(`/admin/product-categories?q=B2X2&limit=50`)).body?.product_categories ?? []
  for (const c of staleCats.filter((c) => String(c.name).startsWith("B2X2 "))) {
    await api(`/admin/product-categories/${c.id}`, { method: "DELETE" })
  }
  log("P0 pilot leftovers from the earlier attempt removed", true, "-", `${staleProducts.length} products, ${staleCats.filter((c) => String(c.name).startsWith("B2X2 ")).length} categories`)

  const catId = {}
  for (const [key, name] of Object.entries(CAT)) {
    const cat = await api("/admin/product-categories", {
      method: "POST",
      body: JSON.stringify({ name, is_active: true, is_internal: false }),
    })
    catId[key] = cat.body?.product_category?.id
    if (!catId[key]) {
      const found = await api(`/admin/product-categories?q=${encodeURIComponent(name)}&limit=10`)
      catId[key] = (found.body?.product_categories ?? []).find((c) => c.name === name)?.id
    }
  }
  log("C0 three sample categories created through the Admin API", Object.values(catId).every(Boolean), "3 ids", JSON.stringify(catId))

  const mixedRule = [{ type: "OEKO-TEX", require_file: true }, { type: "CE", require_file: false }]
  const r1 = await api(`/admin/product-categories/${catId.mixed}`, {
    method: "POST",
    body: JSON.stringify({ metadata: { required_certifications: mixedRule } }),
  })
  log("C1 mixed alternative rule stored verbatim",
    r1.status === 200 && JSON.stringify(r1.body?.product_category?.metadata?.required_certifications) === JSON.stringify(mixedRule),
    JSON.stringify(mixedRule), `${r1.status} ${JSON.stringify(r1.body?.product_category?.metadata)}`)

  const strictRule = [{ type: "OEKO-TEX", require_file: true }]
  const r2 = await api(`/admin/product-categories/${catId.strict}`, {
    method: "POST",
    body: JSON.stringify({ metadata: { required_certifications: strictRule } }),
  })
  log("C2 strict rule (file required) stored",
    r2.status === 200 && JSON.stringify(r2.body?.product_category?.metadata?.required_certifications) === JSON.stringify(strictRule),
    JSON.stringify(strictRule), `${r2.status}`)

  const mk = (handle, categoryId, status, metadata, extra = {}) => ({
    title: `B2X2 sample ${handle}`,
    handle,
    status,
    categories: [{ id: categoryId }],
    options: [{ title: "Size", values: ["M"] }],
    variants: [{ title: `${handle} M`, sku: `${handle.toUpperCase()}-M`, options: { Size: "M" }, prices: [{ amount: 10, currency_code: "usd" }], manage_inventory: false }],
    sales_channels: [{ id: channel }],
    shipping_profile_id: profile,
    ...(metadata ? { metadata } : {}),
    ...extra,
  })
  const create = async (body) => {
    const r = await api("/admin/products", { method: "POST", body: JSON.stringify(body) })
    return { ...r, id: r.body?.product?.id }
  }
  const p = (n) => `b2x2-${n}`

  // ================= A: the defect that was reported =================
  const a = await create(mk(p("ce-no-file"), catId.mixed, "draft", { certification_type: "CE", certification_number: "B2X2-CE-1" }))
  log("A1 draft in the mixed-rule category is allowed", a.status === 200 && a.body?.product?.status === "draft", "200 + draft", `${a.status} ${a.body?.product?.status}`)
  const aPub = await api(`/admin/products/${a.id}`, { method: "POST", body: JSON.stringify({ status: "published" }) })
  log("A2 CE + number, no file, mixed rule -> published (the reported defect)",
    aPub.status === 200 && aPub.body?.product?.status === "published", "200 + published", `${aPub.status} ${aPub.body?.product?.status ?? JSON.stringify(aPub.body)}`)
  const aRead = await api(`/admin/products/${a.id}?fields=id,status,handle,metadata`)
  log("A3 read back: status published, certificate intact",
    aRead.body?.product?.status === "published" && aRead.body?.product?.metadata?.certification_number === "B2X2-CE-1",
    "published + number B2X2-CE-1", JSON.stringify(aRead.body?.product?.metadata))

  // ================= B: the file is really enforced =================
  const b = await create(mk(p("oeko-no-file"), catId.mixed, "draft", { certification_type: "OEKO-TEX", certification_number: "B2X2-OK-1" }))
  const bPub = await api(`/admin/products/${b.id}`, { method: "POST", body: JSON.stringify({ status: "published" }) })
  const bText = JSON.stringify(bPub.body)
  log("B1 OEKO-TEX + number, no file, same category -> rejected for the file",
    bPub.status === 400 && bText.includes("publication-blocked") && bText.includes("certification_file_url"),
    "400 + publication-blocked naming certification_file_url", `${bPub.status} ${bText.includes("certification_file_url") ? "mentions certification_file_url" : bText.slice(0, 200)}`)
  const bRead = await api(`/admin/products/${b.id}?fields=id,status`)
  log("B2 rejected publish left it a draft", bRead.body?.product?.status === "draft", "draft", `${bRead.body?.product?.status}`)

  const b3 = await create(mk(p("no-type"), catId.mixed, "draft", { certification_number: "B2X2-NT-1" }))
  const b3Pub = await api(`/admin/products/${b3.id}`, { method: "POST", body: JSON.stringify({ status: "published" }) })
  const b3Text = JSON.stringify(b3Pub.body)
  log("B3 number but no type -> rejected for the type only, no file complaint",
    b3Pub.status === 400 && b3Text.includes("certification_type") && !b3Text.includes("certification_file_url"),
    "400 naming certification_type only", `${b3Pub.status} type=${b3Text.includes("certification_type")} fileComplaint=${b3Text.includes("certification_file_url")}`)

  // ================= C: clearing the number on a live product =================
  const cClear = await api(`/admin/products/${a.id}`, { method: "POST", body: JSON.stringify({ metadata: { certification_number: "" } }) })
  log("C3 published product, certification_number -> \"\" is rejected",
    cClear.status === 400 && JSON.stringify(cClear.body).includes("publication-blocked"), "400 + publication-blocked", `${cClear.status}`)
  const cNull = await api(`/admin/products/${a.id}`, { method: "POST", body: JSON.stringify({ metadata: { certification_number: null } }) })
  log("C4 certification_number -> null is rejected",
    cNull.status === 400 && JSON.stringify(cNull.body).includes("publication-blocked"), "400 + publication-blocked", `${cNull.status}`)
  const cRead = await api(`/admin/products/${a.id}?fields=id,status,metadata`)
  log("C5 the stored number is unchanged after both rejections",
    cRead.body?.product?.metadata?.certification_number === "B2X2-CE-1", "B2X2-CE-1", JSON.stringify(cRead.body?.product?.metadata))

  // ================= D: moving a published product between categories =================
  // D uses products that genuinely do NOT satisfy the target rule.
  const d = await create(mk(p("move-no-cert"), catId.plain, "published", null))
  log("D0 published product in the plain category, no certificate (precondition)",
    d.status === 200 && d.body?.product?.status === "published", "200 + published", `${d.status}`)
  const dMove = await api(`/admin/products/${d.id}`, { method: "POST", body: JSON.stringify({ categories: [{ id: catId.strict }] }) })
  const dText = JSON.stringify(dMove.body)
  log("D1 move into the strict rule category -> rejected",
    dMove.status === 400 && dText.includes("publication-blocked"), "400 + publication-blocked", `${dMove.status} ${dText.slice(0, 200)}`)
  const dRead = await api(`/admin/products/${d.id}?fields=id,status,categories.id,categories.name`)
  const dNames = (dRead.body?.product?.categories ?? []).map((c) => c.name)
  log("D2 the rejected move left the product only in the plain category",
    dNames.length === 1 && dNames[0] === CAT.plain, `["${CAT.plain}"]`, JSON.stringify(dNames))
  results.push({ label: "D2b product id for the DB cross-check", ok: true, expected: "-", actual: d.id })

  const d2 = await create(mk(p("move-oeko-no-file"), catId.plain, "published", { certification_type: "OEKO-TEX", certification_number: "B2X2-MV-3" }))
  const d2Move = await api(`/admin/products/${d2.id}`, { method: "POST", body: JSON.stringify({ categories: [{ id: catId.mixed }] }) })
  log("D3 move into the mixed rule with OEKO-TEX but no file -> rejected",
    d2Move.status === 400 && JSON.stringify(d2Move.body).includes("publication-blocked"),
    "400 + publication-blocked", `${d2Move.status}`)
  const d2Read = await api(`/admin/products/${d2.id}?fields=id,status,categories.id,categories.name`)
  const d2Names = (d2Read.body?.product?.categories ?? []).map((c) => c.name)
  log("D4 that rejection also left the category link alone", d2Names.length === 1 && d2Names[0] === CAT.plain, `["${CAT.plain}"]`, JSON.stringify(d2Names))

  const d3 = await create(mk(p("move-ce"), catId.plain, "published", { certification_type: "CE", certification_number: "B2X2-MV-4" }))
  const d3Move = await api(`/admin/products/${d3.id}`, { method: "POST", body: JSON.stringify({ categories: [{ id: catId.mixed }] }) })
  log("D5 move into the mixed rule holding CE + number -> allowed", d3Move.status === 200, "200", `${d3Move.status}`)

  const d4 = await api(`/admin/products/${a.id}`, { method: "POST", body: JSON.stringify({ categories: [{ id: catId.plain }] }) })
  log("D6 moving a published product out of the rule category is allowed", d4.status === 200, "200", `${d4.status}`)

  // ================= E: native product import =================
  const header = "Product Handle,Product Title,Product Status,Product Category 1,Product Metadata,Variant Title,Variant SKU,Variant Option 1 Name,Variant Option 1 Value,Variant Price USD\n"
  // Product Metadata must be a valid JSON string in the cell: escape the quotes, never send a bare ""
  const csvCell = (v) => `"${String(v).replace(/"/g, '""')}"`
  const row = (handle, status, meta) =>
    `${handle},B2X2 import ${handle},${status},${catId.strict},${csvCell(meta)},${handle} M,${handle.toUpperCase()}-M,Size,M,10\n`
  const importCsv = async (name, content) => {
    const fd = new FormData()
    fd.append("file", new Blob([content], { type: "text/csv" }), name)
    const res = await fetch(`${BASE}/admin/products/import`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: fd })
    const text = await res.text()
    let body = text
    try { body = JSON.parse(text) } catch {}
    return { status: res.status, body }
  }

  const pubFile = "b2x2-import-published.csv"
  const imp1 = await importCsv(pubFile, header + row(p("import-pub"), "published", JSON.stringify({})))
  log("E1 native /admin/products/import accepts the file", imp1.status === 202 && !!imp1.body?.transaction_id, "202 + transaction_id", `${imp1.status} ${JSON.stringify(imp1.body).slice(0, 200)}`)
  if (imp1.body?.transaction_id) {
    const conf = await api(`/admin/products/import/${imp1.body.transaction_id}/confirm`, { method: "POST", body: JSON.stringify({}) })
    console.info(`   confirm published import: ${conf.status}`)
    await new Promise((r) => setTimeout(r, 14000))
    const created = await api(`/admin/products?handle=${p("import-pub")}&limit=5`)
    const notes = await api("/admin/notifications?limit=10")
    const titles = (notes.body?.notifications ?? []).map((n) => `${n.data?.title ?? ""} | ${n.data?.description ?? ""}`)
    log("E2 the published row without a certificate is not created",
      (created.body?.products ?? []).length === 0, "0 products", `${(created.body?.products ?? []).length} products`)
    log("E3 the admin sees a failed-import notification", titles.some((t) => t.includes(`Failed to import products from file ${pubFile}`)),
      `notification naming ${pubFile}`, JSON.stringify(titles).slice(0, 300))
    results.push({ label: "E3b import transaction", ok: true, expected: "-", actual: imp1.body.transaction_id })
  }

  const imp2 = await importCsv("b2x2-import-draft.csv", header + row(p("import-draft"), "draft", JSON.stringify({})))
  if (imp2.body?.transaction_id) {
    await api(`/admin/products/import/${imp2.body.transaction_id}/confirm`, { method: "POST", body: JSON.stringify({}) })
    await new Promise((r) => setTimeout(r, 14000))
    const created2 = await api(`/admin/products?handle=${p("import-draft")}&limit=5`)
    log("E4 control: the same import route creates the draft row",
      (created2.body?.products ?? []).length === 1 && created2.body?.products?.[0]?.status === "draft",
      "1 product, status draft", `${(created2.body?.products ?? []).length} products, status=${created2.body?.products?.[0]?.status}`)
  } else {
    log("E4 control: the same import route creates the draft row", false, "202 + created", `${imp2.status} ${JSON.stringify(imp2.body).slice(0, 200)}`)
  }

  const failed = results.filter((r) => !r.ok).length
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ base: BASE, total: results.length, failed, catId, results }, null, 2), "utf8")
  console.info(`SUMMARY ${JSON.stringify({ total: results.length, failed, catId })}`)
  if (failed) process.exitCode = 1
}

main().catch((e) => { console.error("ERROR " + (e?.stack || e)); process.exitCode = 2 })

