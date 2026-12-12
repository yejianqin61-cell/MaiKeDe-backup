/**
 * B2 / R-6 follow-up: drives the REAL Admin API on a running backend and reads
 * the database directly, for the three points the recheck could not close:
 *   A. mixed alternatives (one requires a file, one does not)
 *   B. clearing the certificate number on a published product
 *   C. category move into a restricted category (does the link roll back?)
 *   D. native product import (/admin/products/import) reaching the gate
 *
 * Fictional data only, prefix b2r6fix-<tag>. Leftovers of earlier failed runs of
 * this same script (b2r6fix-* products, B2R6FIX % categories) are swept first.
 * Usage: node r6fix-api.mjs <base-url> <out.json> [tag]
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import pg from "pg"

const here = path.dirname(fileURLToPath(import.meta.url))
const base = (process.argv[2] ?? "http://127.0.0.1:9100").replace(/\/$/, "")
const outFile = process.argv[3] ?? path.join(here, "run.json")
const tag = process.argv[4] ?? Date.now().toString(36)

const env = {}
for (const line of fs.readFileSync(path.join(here, "..", ".env"), "utf8").split(/\r?\n/)) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
  if (match) {
    env[match[1]] = match[2].replace(/^"(.*)"$/, "$1")
  }
}

const db = new pg.Client({ connectionString: env.DATABASE_URL })
await db.connect()

const results = []
const check = (label, ok, expected, actual) => {
  results.push({ label, ok, expected, actual })
  console.log(`${ok ? "PASS" : "FAIL"} ${label} :: ${String(actual).slice(0, 300)}`)
}

const sql = async (text, params = []) => (await db.query(text, params)).rows

const counts = async () =>
  (
    await sql(
      `select (select count(*) from product where deleted_at is null)::int as products,
              (select count(*) from product_variant where deleted_at is null)::int as variants,
              (select count(*) from product_category where deleted_at is null)::int as categories`
    )
  )[0]

const productRow = async (handle) =>
  (
    await sql(
      `select id, handle, status, metadata from product where handle = $1 and deleted_at is null`,
      [handle]
    )
  )[0]

const categoryNames = async (productId) =>
  (
    await sql(
      `select c.name from product_category_product l
         join product_category c on c.id = l.product_category_id
        where l.product_id = $1
        order by c.name`,
      [productId]
    )
  ).map((row) => row.name)

let token = null
const api = async (method, route, body, extraHeaders = {}) => {
  const headers = { ...extraHeaders }
  if (token) headers.Authorization = `Bearer ${token}`
  let payload
  if (body instanceof FormData) {
    payload = body
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json"
    payload = JSON.stringify(body)
  }
  const response = await fetch(`${base}${route}`, { method, headers, body: payload })
  const text = await response.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = { raw: text }
  }
  return { status: response.status, body: json, text }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const created = { products: [], categories: [] }

const makeCategory = async (name, metadata, parent) => {
  const res = await api("POST", "/admin/product-categories", {
    name,
    is_active: true,
    ...(parent ? { parent_category_id: parent } : {}),
    ...(metadata ? { metadata } : {}),
  })
  if (res.status !== 200 && res.status !== 201) {
    throw new Error(`category ${name} -> ${res.status} ${res.text.slice(0, 200)}`)
  }
  created.categories.push(res.body.product_category.id)
  return res.body.product_category.id
}

const makeProduct = async (handle, categoryId, { status = "draft", metadata } = {}) => {
  const res = await api("POST", "/admin/products", {
    title: `B2R6FIX ${handle}`,
    handle,
    status,
    description: "b2r6fix sample",
    categories: [{ id: categoryId }],
    ...(metadata ? { metadata } : {}),
    options: [{ title: "Size", values: ["M"] }],
    variants: [
      {
        title: `B2R6FIX ${handle} M`,
        sku: `B2R6FIX-${handle}-M`.toUpperCase(),
        options: { Size: "M" },
        prices: [{ currency_code: "usd", amount: 10 }],
      },
    ],
  })
  if (res.status !== 200 && res.status !== 201) {
    throw new Error(`product ${handle} -> ${res.status} ${res.text.slice(0, 300)}`)
  }
  created.products.push(res.body.product.id)
  return res.body.product
}

const importCsv = async (name, rows) => {
  const confirmations = []
  const form = new FormData()
  form.append("file", new Blob([rows], { type: "text/csv" }), name)
  const start = await api("POST", "/admin/products/import", form)
  confirmations.push({ step: "start", status: start.status, body: start.body })
  if (start.status !== 202) {
    return { confirmations, transactionId: null }
  }
  const confirm = await api("POST", `/admin/products/import/${start.body.transaction_id}/confirm`)
  confirmations.push({ step: "confirm", status: confirm.status, body: confirm.body })
  return { confirmations, transactionId: start.body.transaction_id }
}

const waitForHandle = async (handle, timeoutMs = 45000) => {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    const found = await productRow(handle)
    if (found) return found
    await sleep(1000)
  }
  return null
}

try {
  const health = await fetch(`${base}/health`)
  check("H the backend answers /health", health.status === 200, "200", String(health.status))

  const login = await api("POST", "/auth/user/emailpass", {
    email: env.R6_ADMIN_EMAIL ?? "dev-admin@maikede.local",
    password: env.R6_ADMIN_PASSWORD ?? "MaikedeDev2026!",
  })
  token = login.body?.token
  check("L dev admin signs in over the real Admin API", !!token, "token", login.status)
  if (!token) throw new Error("no admin token")

  // Sweep only this script's own leftovers, so the baseline is meaningful.
  const staleProducts = await sql(
    `select id, handle from product where handle like 'b2r6fix-%' and deleted_at is null`
  )
  for (const row of staleProducts) {
    await api("DELETE", `/admin/products/${row.id}`)
  }
  const staleCategories = await sql(
    `select id, name from product_category where name like 'B2R6FIX %' and deleted_at is null`
  )
  for (const row of staleCategories) {
    await api("DELETE", `/admin/product-categories/${row.id}`)
  }
  if (staleProducts.length || staleCategories.length) {
    await sleep(1000)
  }
  const swept = {
    products: staleProducts.map((row) => row.handle),
    categories: staleCategories.map((row) => row.name),
  }

  const before = await counts()
  const categoryTables = (
    await sql(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_name like '%categor%' order by table_name`
    )
  ).map((row) => row.table_name)

  const plainCat = await makeCategory(`B2R6FIX Plain ${tag}`, undefined)
  const altCat = await makeCategory(`B2R6FIX Alt ${tag}`, {
    required_certifications: [
      { type: "OEKO-TEX", require_file: true },
      { type: "CE", require_file: false },
    ],
  })
  const strictCat = await makeCategory(`B2R6FIX Strict ${tag}`, {
    required_certifications: [{ type: "OEKO-TEX", require_file: true }],
  })

  const altRead = await api("GET", `/admin/product-categories/${altCat}`)
  check(
    "A0 the mixed rule really is stored on the category",
    JSON.stringify(altRead.body?.product_category?.metadata?.required_certifications ?? null) ===
      JSON.stringify([
        { type: "OEKO-TEX", require_file: true },
        { type: "CE", require_file: false },
      ]),
    "OEKO-TEX(file) or CE(no file)",
    JSON.stringify(altRead.body?.product_category?.metadata ?? null)
  )

  // A1: CE (no file required) against a category whose OEKO-TEX alternative wants a file.
  const ceHandle = `b2r6fix-alt-ce-${tag}`
  const ceDraft = await makeProduct(ceHandle, altCat, {
    metadata: { certification_type: "CE", certification_number: "CE-FIX-1" },
  })
  const cePublish = await api("POST", `/admin/products/${ceDraft.id}`, { status: "published" })
  const ceRow = await productRow(ceHandle)
  check(
    "A1 CE + number, no file, publishes under [OEKO-TEX(file) | CE(no file)]",
    cePublish.status === 200 && ceRow?.status === "published",
    "200 + status=published",
    `${cePublish.status} status=${ceRow?.status} ${String(cePublish.body?.message ?? "").slice(0, 200)}`
  )

  // A2: the same mixed rule, but the product claims the OEKO-TEX alternative without a file.
  const oekoNoFile = `b2r6fix-alt-oeko-nofile-${tag}`
  const oekoDraft = await makeProduct(oekoNoFile, altCat, {
    metadata: { certification_type: "OEKO-TEX", certification_number: "OK-FIX-1" },
  })
  const oekoPublish = await api("POST", `/admin/products/${oekoDraft.id}`, { status: "published" })
  const oekoRow = await productRow(oekoNoFile)
  check(
    "A2 OEKO-TEX + number without the file is still blocked by the same mixed rule",
    oekoPublish.status === 400 &&
      /publication-blocked/.test(oekoPublish.text) &&
      /certification_file_url/.test(oekoPublish.text) &&
      oekoRow?.status === "draft",
    "400 + certification_file_url + status=draft",
    `${oekoPublish.status} status=${oekoRow?.status}`
  )

  // A3: nothing matched at all -> type reported, the file requirement is not.
  const noType = `b2r6fix-alt-notype-${tag}`
  const noTypeDraft = await makeProduct(noType, altCat, {
    metadata: { certification_number: "X-1" },
  })
  const noTypePublish = await api("POST", `/admin/products/${noTypeDraft.id}`, {
    status: "published",
  })
  check(
    "A3 an unmatched certificate reports the type but not the file",
    noTypePublish.status === 400 &&
      /certification_type/.test(noTypePublish.text) &&
      !/certification_file_url/.test(noTypePublish.text),
    "400 mentioning certification_type only",
    `${noTypePublish.status} ${String(noTypePublish.body?.message ?? "").slice(0, 240)}`
  )

  // A4: single-alternative control - CE cannot satisfy a category that only lists OEKO-TEX(file).
  const strictCe = `b2r6fix-strict-ce-${tag}`
  const strictCeDraft = await makeProduct(strictCe, strictCat, {
    metadata: { certification_type: "CE", certification_number: "CE-FIX-2" },
  })
  const strictCePublish = await api("POST", `/admin/products/${strictCeDraft.id}`, {
    status: "published",
  })
  check(
    "A4 CE cannot satisfy a category that only requires OEKO-TEX",
    strictCePublish.status === 400 && /certification_type/.test(strictCePublish.text),
    "400 mentioning certification_type",
    `${strictCePublish.status}`
  )

  // B1: a properly certified product publishes in the strict category.
  const certHandle = `b2r6fix-cert-${tag}`
  const certProduct = await makeProduct(certHandle, strictCat, {
    metadata: {
      certification_type: "OEKO-TEX",
      certification_number: "B2R6FIX-9",
      certification_file_url: "https://example.invalid/b2r6fix.pdf",
    },
  })
  const certPublish = await api("POST", `/admin/products/${certProduct.id}`, {
    status: "published",
  })
  const certRow = await productRow(certHandle)
  check(
    "B1 a complete certificate still publishes",
    certPublish.status === 200 && certRow?.status === "published",
    "200 + status=published",
    `${certPublish.status} status=${certRow?.status}`
  )

  // B2: blanking the number on a published product (what the Admin product page sends).
  const blank = await api("POST", `/admin/products/${certProduct.id}`, {
    metadata: { certification_number: "" },
  })
  const afterBlank = await productRow(certHandle)
  check(
    "B2 blanking certification_number on a published product is rejected",
    blank.status === 400 && /publication-blocked/.test(blank.text),
    "400 + [publication-blocked]",
    `${blank.status} ${String(blank.body?.message ?? "").slice(0, 200)}`
  )
  check(
    "B2b the rejected blank leaves the stored number intact",
    afterBlank?.metadata?.certification_number === "B2R6FIX-9",
    'metadata.certification_number="B2R6FIX-9"',
    JSON.stringify(afterBlank?.metadata ?? null)
  )

  // B3: sending metadata without the key merges instead of deleting (the "no error" run).
  const omit = await api("POST", `/admin/products/${certProduct.id}`, {
    title: `B2R6FIX ${certHandle} edited`,
    metadata: { certification_issuer: "SGS" },
  })
  const afterOmit = await productRow(certHandle)
  check(
    "B3 an update that omits the key merges and keeps the number",
    omit.status === 200 && afterOmit?.metadata?.certification_number === "B2R6FIX-9",
    "200 + number kept",
    `${omit.status} ${JSON.stringify(afterOmit?.metadata ?? null)}`
  )

  // B4: explicit null - either rejected, or the number survives.
  const nulled = await api("POST", `/admin/products/${certProduct.id}`, {
    metadata: { certification_number: null },
  })
  const afterNull = await productRow(certHandle)
  check(
    "B4 an explicit null is rejected or leaves the stored number",
    (nulled.status === 400 && /publication-blocked/.test(nulled.text)) ||
      afterNull?.metadata?.certification_number === "B2R6FIX-9",
    "400, or number kept",
    `${nulled.status} ${JSON.stringify(afterNull?.metadata ?? null)}`
  )

  // C: moving a published product into the restricted category.
  const moveHandle = `b2r6fix-move-${tag}`
  const movable = await makeProduct(moveHandle, plainCat)
  const publishPlain = await api("POST", `/admin/products/${movable.id}`, {
    status: "published",
  })
  check(
    "C0 precondition: published product in a plain category",
    publishPlain.status === 200 && (await productRow(moveHandle))?.status === "published",
    "200 + status=published",
    String(publishPlain.status)
  )
  const moveOne = await api("POST", `/admin/products/${movable.id}`, {
    categories: [{ id: strictCat }],
  })
  const afterMoveOne = await categoryNames(movable.id)
  check(
    "C1 the rejected move returns 400 with the gate message",
    moveOne.status === 400 && /publication-blocked/.test(moveOne.text),
    "400 + [publication-blocked]",
    `${moveOne.status}`
  )
  check(
    "C2 the category link really rolls back (direct DB read)",
    JSON.stringify(afterMoveOne) === JSON.stringify([`B2R6FIX Plain ${tag}`]),
    `["B2R6FIX Plain ${tag}"]`,
    JSON.stringify(afterMoveOne)
  )
  const moveTwo = await api("POST", `/admin/products/${movable.id}`, {
    categories: [{ id: strictCat }],
  })
  const afterMoveTwo = await categoryNames(movable.id)
  check(
    "C3 a second rejected move also leaves the link unchanged",
    moveTwo.status === 400 && JSON.stringify(afterMoveTwo) === JSON.stringify([`B2R6FIX Plain ${tag}`]),
    `400 + ["B2R6FIX Plain ${tag}"]`,
    `${moveTwo.status} ${JSON.stringify(afterMoveTwo)}`
  )
  const moveCertified = await api("POST", `/admin/products/${movable.id}`, {
    metadata: {
      certification_type: "OEKO-TEX",
      certification_number: "B2R6FIX-MOVE",
      certification_file_url: "https://example.invalid/move.pdf",
    },
    categories: [{ id: strictCat }],
  })
  const afterMoveOk = await categoryNames(movable.id)
  check(
    "C4 filling the certificate lets the same move through",
    moveCertified.status === 200 && JSON.stringify(afterMoveOk) === JSON.stringify([`B2R6FIX Strict ${tag}`]),
    `200 + ["B2R6FIX Strict ${tag}"]`,
    `${moveCertified.status} ${JSON.stringify(afterMoveOk)}`
  )

  // C5: moving a draft into the restricted category is allowed (the gate guards 上架 only).
  const draftHandle = `b2r6fix-move-draft-${tag}`
  const movableDraft = await makeProduct(draftHandle, plainCat)
  const draftMove = await api("POST", `/admin/products/${movableDraft.id}`, {
    categories: [{ id: strictCat }],
  })
  const draftNames = await categoryNames(movableDraft.id)
  check(
    "C5 a draft may be filed into the restricted category",
    draftMove.status === 200 && JSON.stringify(draftNames) === JSON.stringify([`B2R6FIX Strict ${tag}`]),
    `200 + ["B2R6FIX Strict ${tag}"]`,
    `${draftMove.status} ${JSON.stringify(draftNames)}`
  )

  // D: native product import.
  const header =
    "Product Handle,Product Title,Product Description,Product Status,Product Category 1,Variant Title,Variant SKU,Variant Option 1 Name,Variant Option 1 Value,Variant Price USD"
  const importPublished = `b2r6fix-imp-pub-${tag}`
  const d1 = await importCsv("b2r6fix-imp-published.csv", [
    header,
    `${importPublished},B2R6FIX import published,B2R6FIX import published.,published,${strictCat},B2R6FIX ${importPublished} M,${`B2R6FIX-${importPublished}-M`.toUpperCase()},Size,M,10`,
  ].join("\r\n"))
  const d1Row = await waitForHandle(importPublished, 20000)
  check(
    "D1 native import of a published row into a restricted category is accepted for processing",
    d1.confirmations[0].status === 202 &&
      d1.confirmations[0].body?.summary?.toCreate === 1,
    "202 + toCreate 1",
    JSON.stringify(d1.confirmations[0])
  )
  check(
    "D2 that product is not created (gate blocked the import)",
    d1Row === null,
    "no row",
    d1Row ? `created ${d1Row.id}` : "no row"
  )

  const importDraft = `b2r6fix-imp-draft-${tag}`
  const d3 = await importCsv("b2r6fix-imp-draft.csv", [
    header,
    `${importDraft},B2R6FIX import draft,B2R6FIX import draft.,draft,${strictCat},B2R6FIX ${importDraft} M,${`B2R6FIX-${importDraft}-M`.toUpperCase()},Size,M,10`,
  ].join("\r\n"))
  const d3Row = await waitForHandle(importDraft, 30000)
  check(
    "D3 the same import as a draft row is created",
    d3.confirmations[0].status === 202 && d3Row?.status === "draft",
    "202 + created with status=draft",
    `${d3.confirmations[0].status} status=${d3Row?.status}`
  )
  if (d3Row) created.products.push(d3Row.id)

  const importPlain = `b2r6fix-imp-plain-${tag}`
  const d4 = await importCsv("b2r6fix-imp-plain.csv", [
    header,
    `${importPlain},B2R6FIX import plain,B2R6FIX import plain.,published,${plainCat},B2R6FIX ${importPlain} M,${`B2R6FIX-${importPlain}-M`.toUpperCase()},Size,M,10`,
  ].join("\r\n"))
  const d4Row = await waitForHandle(importPlain, 30000)
  check(
    "D4 the same published row imports fine in a plain category (control)",
    d4.confirmations[0].status === 202 && d4Row?.status === "published",
    "202 + created with status=published",
    `${d4.confirmations[0].status} status=${d4Row?.status}`
  )
  if (d4Row) created.products.push(d4Row.id)

  const notifications = await api("GET", "/admin/notifications?limit=50")
  const importNotifications = (notifications.body?.notifications ?? []).filter(
    (item) => item.data?.title === "Product import"
  )
  check(
    "D5 the blocked import leaves a failed-import notification",
    importNotifications.some((item) =>
      String(item.data?.description ?? "").includes("b2r6fix-imp-published.csv")
    ),
    "notification naming the blocked file",
    JSON.stringify(importNotifications.map((item) => item.data?.description))
  )

  const beforeCleanup = await counts()

  // Cleanup: only rows this run created.
  for (const id of created.products) {
    await api("DELETE", `/admin/products/${id}`)
  }
  for (const id of created.categories) {
    await api("DELETE", `/admin/product-categories/${id}`)
  }
  await sleep(2000)
  const after = await counts()

  const summary = {
    tag,
    base,
    ranAt: new Date().toISOString(),
    swept,
    before,
    beforeCleanup,
    after,
    categoryTables,
    leftovers: {
      products: (await sql(`select handle from product where handle like 'b2r6fix-%'`)).map(
        (row) => row.handle
      ),
      categories: (
        await sql(`select name from product_category where name like 'B2R6FIX %'`)
      ).map((row) => row.name),
    },
    total: results.length,
    failed: results.filter((item) => !item.ok).length,
    results,
  }
  fs.writeFileSync(outFile, JSON.stringify(summary, null, 2))
  console.log(`\n${summary.total - summary.failed}/${summary.total} checks passed -> ${outFile}`)
  process.exitCode = summary.failed === 0 ? 0 : 1
} catch (error) {
  console.error("RUN ERROR", error)
  fs.writeFileSync(
    outFile,
    JSON.stringify({ tag, base, error: String(error), results }, null, 2)
  )
  process.exitCode = 2
} finally {
  await db.end()
}
