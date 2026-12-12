/**
 * B2 / R-6 INDEPENDENT recheck at HEAD c743b22 (maikede-test).
 * Samples use their own b2x2 prefix and are left in place for a direct DB read.
 * Run: node .b2x2-scratch\b2x2-api.mjs <base> <outJson>
 */
import fs from "node:fs"

const BASE = process.argv[2] || "http://127.0.0.1:9300"
const OUT = process.argv[3] || ""
const EMAIL = "b2x2-recheck@example.invalid"
const PASSWORD = process.env.B2X2_PASSWORD
const TAG = "B2X2"
const CAT = {
  mixed: `${TAG} Mixed Rule`,
  strict: `${TAG} Strict Rule`,
  plain: `${TAG} Plain`,
}
const results = []
const log = (label, ok, expected, actual) => {
  results.push({ label, ok, expected, actual })
  console.info(`${ok ? "PASS" : "FAIL"} ${label}\n   expected: ${expected}\n   actual:   ${actual}`)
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
  log("H0 real Admin API sign-in", auth.status === 200 && !!token, "200 + token", `${auth.status} token=${token ? "yes" : "no"}`)
  if (!token) throw new Error("no admin token")

  const channel = (await api("/admin/sales-channels?limit=1")).body?.sales_channels?.[0]?.id
  const profile = (await api("/admin/shipping-profiles?limit=1")).body?.shipping_profiles?.[0]?.id
  console.info(`channel=${channel} profile=${profile}`)

  // --- categories -------------------------------------------------------
  const catId = {}
  for (const [key, name] of Object.entries(CAT)) {
    const cat = await api("/admin/product-categories", {
      method: "POST",
      body: JSON.stringify({ name, is_active: true, is_internal: false }),
    })
    catId[key] = cat.body?.product_category?.id
    if (!catId[key]) {
      // reuse if the name already exists from an aborted run
      const found = await api(`/admin/product-categories?q=${encodeURIComponent(name)}&limit=10`)
      catId[key] = (found.body?.product_categories ?? []).find((c) => c.name === name)?.id
    }
  }
  log("C0 three sample categories exist", Object.values(catId).every(Boolean), "3 ids", JSON.stringify(catId))

  const mixedRule = [{ type: "OEKO-TEX", require_file: true }, { type: "CE", require_file: false }]
  const r1 = await api(`/admin/product-categories/${catId.mixed}`, {
    method: "POST",
    body: JSON.stringify({ metadata: { required_certifications: mixedRule } }),
  })
  log("C1 mixed rule stored verbatim on the category",
    r1.status === 200 && JSON.stringify(r1.body?.product_category?.metadata?.required_certifications) === JSON.stringify(mixedRule),
    JSON.stringify(mixedRule), `${r1.status} ${JSON.stringify(r1.body?.product_category?.metadata)}`)

  const r2 = await api(`/admin/product-categories/${catId.strict}`, {
    method: "POST",
    body: JSON.stringify({ metadata: { required_certifications: [{ type: "OEKO-TEX", require_file: true }] } }),
  })
  log("C2 strict rule stored on the category", r2.status === 200, "200", `${r2.status}`)

  // --- helpers ----------------------------------------------------------
  const variant = (handle, suffix) => ({
    title: `${handle} M`,
    sku: `${handle.toUpperCase()}-M`,
    options: { Size: "M" },
    prices: [{ amount: 10, currency_code: "usd" }],
    manage_inventory: false,
  })
  const productBody = (handle, categoryId, status, metadata = {}, extra = {}) => ({
    title: `B2X2 sample ${handle}`,
    handle,
    status,
    categories: [{ id: categoryId }],
    options: [{ title: "Size", values: ["M"] }],
    variants: [variant(handle, "M")],
    sales_channels: [{ id: channel }],
    shipping_profile_id: profile,
    ...(Object.keys(metadata).length ? { metadata } : {}),
    ...extra,
  })
  const p = (name) => `b2x2-${name}`

  // --- A: the fix target ------------------------------------------------
  const aDraft = await api("/admin/products", {
    method: "POST",
    body: JSON.stringify(productBody(p("ce-no-file"), catId.mixed, "draft", {
      certification_type: "CE",
      certification_number: "B2X2-CE-1",
    })),
  })
  const aId = aDraft.body?.product?.id
  log("A1 draft product in the mixed-rule category is allowed",
    aDraft.status === 200 && aDraft.body?.product?.status === "draft", "200 + draft",
    `${aDraft.status} ${aDraft.body?.product?.status ?? JSON.stringify(aDraft.body).slice(0, 160)}`)

  const aPublish = await api(`/admin/products/${aId}`, { method: "POST", body: JSON.stringify({ status: "published" }) })
  const aText = JSON.stringify(aPublish.body)
  log("A2 CE + number, no file, mixed rule -> published (the reported defect)",
    aPublish.status === 200 && aPublish.body?.product?.status === "published",
    "200 + published", `${aPublish.status} ${aText.slice(0, 240)}`)

  const aRead = await api(`/admin/products/${aId}?fields=id,status,metadata,handle`)
  log("A3 stored status is published", aRead.body?.product?.status === "published", "published", `${aRead.body?.product?.status}`)
  results.push({ label: "A3b stored metadata (for the DB cross-check)", ok: true, expected: "-", actual: JSON.stringify(aRead.body?.product?.metadata) })

  // --- B: file really required for OEKO-TEX ----------------------------
  const bDraft = await api("/admin/products", {
    method: "POST",
    body: JSON.stringify(productBody(p("oeko-no-file"), catId.mixed, "draft", {
      certification_type: "OEKO-TEX",
      certification_number: "B2X2-OK-1",
    })),
  })
  const bId = bDraft.body?.product?.id
  const bPublish = await api(`/admin/products/${bId}`, { method: "POST", body: JSON.stringify({ status: "published" }) })
  const bText = JSON.stringify(bPublish.body)
  log("B1 OEKO-TEX + number, no file, same category -> rejected for the missing file",
    bPublish.status === 400 && bText.includes("publication-blocked") && bText.includes("certification_file_url"),
    "400 + publication-blocked + certification_file_url", `${bPublish.status} ${bText.slice(0, 240)}`)
  const bRead = await api(`/admin/products/${bId}?fields=id,status`)
  log("B2 rejected publish left the product as draft", bRead.body?.product?.status === "draft", "draft", `${bRead.body?.product?.status}`)

  // --- B3: type mismatch must not complain about the file -------------
  const b3Draft = await api("/admin/products", {
    method: "POST",
    body: JSON.stringify(productBody(p("no-type"), catId.mixed, "draft", { certification_number: "B2X2-NT-1" })),
  })
  const b3Publish = await api(`/admin/products/${b3Draft.body?.product?.id}`, { method: "POST", body: JSON.stringify({ status: "published" }) })
  const b3Text = JSON.stringify(b3Publish.body)
  log("B3 number only, no type -> rejected for the type only",
    b3Publish.status === 400 && b3Text.includes("certification_type") && !b3Text.includes("certification_file_url"),
    "400 naming certification_type, silent about the file", `${b3Publish.status} ${b3Text.slice(0, 240)}`)

  // --- C: clearing the number on a published product -------------------
  const cClear = await api(`/admin/products/${aId}`, {
    method: "POST",
    body: JSON.stringify({ metadata: { certification_number: "" } }),
  })
  log("C3 published product, certification_number set to empty string -> rejected",
    cClear.status === 400 && JSON.stringify(cClear.body).includes("publication-blocked"),
    "400 + publication-blocked", `${cClear.status} ${JSON.stringify(cClear.body).slice(0, 200)}`)

  const cNull = await api(`/admin/products/${aId}`, {
    method: "POST",
    body: JSON.stringify({ metadata: { certification_number: null } }),
  })
  log("C4 same product, certification_number null -> rejected",
    cNull.status === 400 && JSON.stringify(cNull.body).includes("publication-blocked"),
    "400 + publication-blocked", `${cNull.status} ${JSON.stringify(cNull.body).slice(0, 200)}`)

  const cRead = await api(`/admin/products/${aId}?fields=id,status,metadata`)
  const cMeta = cRead.body?.product?.metadata ?? {}
  log("C5 after both rejections the number is still B2X2-CE-1 (rollback)",
    cMeta.certification_number === "B2X2-CE-1", "B2X2-CE-1", JSON.stringify(cMeta))

  // --- D: moving a published product into a rule category --------------
  const dPub = await api("/admin/products", {
    method: "POST",
    body: JSON.stringify(productBody(p("move-in"), catId.plain, "published", { certification_type: "CE", certification_number: "B2X2-MV-1" })),
  })
  const dId = dPub.body?.product?.id
  log("D0 published product in the plain category (precondition)",
    dPub.status === 200 && dPub.body?.product?.status === "published", "200 + published", `${dPub.status}`)

  const dMove = await api(`/admin/products/${dId}`, { method: "POST", body: JSON.stringify({ categories: [{ id: catId.mixed }] }) })
  log("D1 move into the rule category -> rejected",
    dMove.status === 400 && JSON.stringify(dMove.body).includes("publication-blocked"),
    "400 + publication-blocked", `${dMove.status} ${JSON.stringify(dMove.body).slice(0, 220)}`)

  const dRead = await api(`/admin/products/${dId}?fields=id,status,categories.id,categories.name`)
  const dNames = (dRead.body?.product?.categories ?? []).map((c) => c.name)
  log("D2 after the rejection the product is still only in the plain category",
    dNames.length === 1 && dNames[0] === CAT.plain, `["${CAT.plain}"]`, JSON.stringify(dNames))

  const dOut = await api(`/admin/products/${dId}`, {
    method: "POST",
    body: JSON.stringify({ categories: [{ id: catId.mixed }], metadata: { certification_type: "OEKO-TEX", certification_number: "B2X2-MV-2", certification_file_url: "https://example.invalid/b2x2-cert.pdf" } }),
  })
  log("D3 same move with a complete certificate -> accepted", dOut.status === 200, "200", `${dOut.status} ${JSON.stringify(dOut.body).slice(0, 160)}`)

  const dBack = await api(`/admin/products/${dId}`, { method: "POST", body: JSON.stringify({ categories: [{ id: catId.plain }] }) })
  log("D4 moving out of the rule category is allowed", dBack.status === 200, "200", `${dBack.status}`)

  // --- E: native product import ---------------------------------------
  const header = "Product Handle,Product Title,Product Status,Product Category 1,Product Metadata,Variant SKU,Variant Option 1 Name,Variant Option 1 Value,Variant Price USD,Shipping Profile Id\n"
  const row = (handle, status, meta) =>
    `${handle},B2X2 import ${handle},${status},${catId.strict},"${meta.replace(/"/g, '""')}",${handle.toUpperCase()}-M,Size,M,10,${profile}\n`
  const importCsv = async (name, content) => {
    const fd = new FormData()
    fd.append("file", new Blob([content], { type: "text/csv" }), name)
    const res = await fetch(`${BASE}/admin/products/import`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: fd,
    })
    const text = await res.text()
    let body = text
    try { body = JSON.parse(text) } catch {}
    return { status: res.status, body }
  }

  const pubFile = "b2x2-import-published.csv"
  const imp1 = await importCsv(pubFile, header + row(p("import-pub"), "published", '{"certification_type":"CE","certification_number":"B2X2-IMP-1"}'))
  log("E1 native /admin/products/import accepts the workbook",
    imp1.status === 202 && !!imp1.body?.transaction_id, "202 + transaction_id",
    `${imp1.status} ${JSON.stringify(imp1.body).slice(0, 200)}`)
  if (imp1.body?.transaction_id) {
    const conf = await api(`/admin/products/import/${imp1.body.transaction_id}/confirm`, { method: "POST", body: JSON.stringify({}) })
    console.info(`   confirm published import: ${conf.status}`)
    await new Promise((r) => setTimeout(r, 12000))
    const created = await api(`/admin/products?handle=${p("import-pub")}&limit=5`)
    const notes = await api("/admin/notifications?limit=10")
    const titles = (notes.body?.notifications ?? []).map((n) => String(n.data?.title ?? "") + " | " + String(n.data?.description ?? ""))
    log("E2 a published import row that lacks the required certificate is not created",
      (created.body?.products ?? []).length === 0, "0 products with that handle",
      `${(created.body?.products ?? []).length} products`)
    log("E3 the failed import is visible to the admin as a notification",
      titles.some((t) => t.includes(`Failed to import products from file ${pubFile}`)),
      `notification naming ${pubFile}`, JSON.stringify(titles).slice(0, 300))
    results.push({ label: "E3b import transaction id", ok: true, expected: "-", actual: imp1.body.transaction_id })
  }

  const draftFile = "b2x2-import-draft.csv"
  const imp2 = await importCsv(draftFile, header + row(p("import-draft"), "draft", "{}"))
  if (imp2.body?.transaction_id) {
    await api(`/admin/products/import/${imp2.body.transaction_id}/confirm`, { method: "POST", body: JSON.stringify({}) })
    await new Promise((r) => setTimeout(r, 12000))
    const created2 = await api(`/admin/products?handle=${p("import-draft")}&limit=5`)
    log("E4 control: the same import route creates a draft row",
      (created2.body?.products ?? []).length === 1 && created2.body?.products?.[0]?.status === "draft",
      "1 product, status draft", `${(created2.body?.products ?? []).length} products, status=${created2.body?.products?.[0]?.status}`)
  } else {
    log("E4 control: the same import route creates a draft row", false, "202 + created", `${imp2.status} ${JSON.stringify(imp2.body).slice(0, 200)}`)
  }

  const failed = results.filter((r) => !r.ok).length
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ base: BASE, total: results.length, failed, catId, results }, null, 2), "utf8")
  console.info(`SUMMARY ${JSON.stringify({ total: results.length, failed, catId })}`)
  if (failed) process.exitCode = 1
}

main().catch((e) => { console.error("ERROR " + (e?.stack || e)); process.exitCode = 2 })
