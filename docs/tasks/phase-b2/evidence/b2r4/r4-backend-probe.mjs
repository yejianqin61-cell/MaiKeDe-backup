// R-4 backend behaviour probe (read-only + one guest question).
// Runs against a real Medusa store API. Reads:
//   R4_BASE           e.g. http://127.0.0.1:9100
//   R4_PK             publishable api key (x-publishable-api-key)
//   R4_PRODUCT_ID     a real product id
//   R4_OTHER_PRODUCT_ID  a different real product id
//   R4_CUSTOMER_TOKEN (optional) bearer token of a signed-in customer
// Writes a PASS/FAIL line per check to R4_OUT (default stdout).
// Exit 0 when no check fails, 2 when a check fails, 3 on script error.
import { writeFileSync } from "node:fs"

const base = (process.env.R4_BASE || "http://127.0.0.1:9100").replace(/\/+$/, "")
const pk = process.env.R4_PK || ""
const productId = process.env.R4_PRODUCT_ID || ""
const otherId = process.env.R4_OTHER_PRODUCT_ID || ""
const customerToken = process.env.R4_CUSTOMER_TOKEN || ""
const outPath = process.env.R4_OUT || ""
const lines = []

const record = (ok, label, detail) => {
  lines.push(`${ok ? "PASS" : "FAIL"} ${label} -> ${detail}`)
}

async function call(method, path, { body, token, pk: usePk = true, headers = {} } = {}) {
  const h = { "content-type": "application/json", ...headers }
  if (usePk && pk) h["x-publishable-api-key"] = pk
  if (token) h.authorization = `Bearer ${token}`
  const r = await fetch(base + path, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let json = null
  const text = await r.text()
  try { json = text ? JSON.parse(text) : null } catch { json = { raw: text.slice(0, 300) } }
  return { status: r.status, json, text }
}

const PNG_1PX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

try {
  if (!productId) throw new Error("R4_PRODUCT_ID is required")

  // 0. routes are mounted (non-404) -- proves the run reaches R-4, not some other build.
  const mountedGet = await call("GET", `/store/products/${productId}/reviews`)
  record(mountedGet.status !== 404, "M0 review list route mounted", `GET -> HTTP ${mountedGet.status}`)
  const mountedQ = await call("GET", `/store/questions?product_id=${encodeURIComponent(productId)}`)
  record(mountedQ.status !== 404, "M1 question list route mounted", `GET -> HTTP ${mountedQ.status}`)

  // A9 / A11: public reads work without sign-in and leak nothing private.
  const list = await call("GET", `/store/products/${productId}/reviews?limit=10`)
  record(list.status === 200, "A9 public review list 200", `HTTP ${list.status}`)
  const listText = list.text || ""
  const leaks = ["email", "_hash", "access_key", "password"].filter((k) => listText.toLowerCase().includes(k))
  record(leaks.length === 0, "A9 public review list leaks no private fields", leaks.length ? `found ${leaks.join(",")}` : "none")
  record(list.json?.reviews?.every?.((r) => r.author === "Verified buyer" || r.author === undefined) ?? false, "A9 author shown as Verified buyer", JSON.stringify(list.json?.reviews?.map?.((r) => r.author) ?? null))

  const qlist = await call("GET", `/store/questions?product_id=${encodeURIComponent(productId)}`)
  record(qlist.status === 200, "A11 public question list 200", `HTTP ${qlist.status}`)
  record(!qlist.text.includes("asker"), "A11 question list exposes no asker identity", qlist.text.includes("asker") ? "asker field present" : "none")

  // A10: a guest can submit a question; it then appears in the public read.
  const qText = `R-4 probe question ${new Date().toISOString()}`
  const qPost = await call("POST", "/store/questions", { body: { product_id: productId, question: qText } })
  record([200, 201].includes(qPost.status), "A10 guest submits a question", `HTTP ${qPost.status}`)
  const qAfter = await call("GET", `/store/questions?product_id=${encodeURIComponent(productId)}&limit=50`)
  record((qAfter.json?.questions ?? []).some((q) => q.question === qText), "A11 submitted question is publicly readable", `${(qAfter.json?.questions ?? []).length} question(s)`)

  // Input boundary: a question body cannot set an author, and a bogus product is refused.
  const qForged = await call("POST", "/store/questions", { body: { product_id: productId, question: qText + " x", asker_id: "cus_fake" } })
  record([400, 422].includes(qForged.status), "A10+ question body cannot set asker_id", `HTTP ${qForged.status}`)
  const qShort = await call("POST", "/store/questions", { body: { product_id: productId, question: "hi" } })
  record([400, 422].includes(qShort.status), "A10+ too-short question refused", `HTTP ${qShort.status}`)

  // A4: anonymous review is refused.
  const anon = await call("POST", `/store/products/${productId}/reviews`, {
    body: { product_id: productId, rating: 5, title: "t", content: "c" },
  })
  record([401, 403).includes(anon.status), "A4 anonymous review refused", `HTTP ${anon.status}`)

  // A5: a forged customer header is refused (needs a real token to be meaningful).
  if (customerToken) {
    const forged = await call("POST", `/store/products/${productId}/reviews`, {
      body: { product_id: productId, rating: 5, title: "t", content: "c" },
      token: customerToken,
      headers: { "x-customer-id": "cus_forged_probe" },
    })
    record([401, 403].includes(forged.status), "A5 forged x-customer-id refused", `HTTP ${forged.status}`)

    // Body cannot name another customer / order / status.
    const bodyForge = await call("POST", `/store/products/${productId}/reviews`, {
      body: { product_id: productId, rating: 5, title: "t", content: "c", customer_id: "cus_forged_probe" },
      token: customerToken,
    })
    record([400, 422].includes(bodyForge.status), "A5 body cannot set customer_id", `HTTP ${bodyForge.status}`)

    // A3: buying nothing here, so any product must be refused for a fresh customer.
    const unbought = await call("POST", `/store/products/${productId}/reviews`, {
      body: { product_id: productId, rating: 5, title: "t", content: "c" },
      token: customerToken,
    })
    record([400, 403, 422].includes(unbought.status), "A3 review without a matching order refused", `HTTP ${unbought.status}`)

    // A7/A8: image boundary on the same (refused-for-other-reasons) route.
    const fakeImg = "data:image/png;base64,bm90YXBuZw=="
    const badImg = await call("POST", `/store/products/${productId}/reviews`, {
      body: { product_id: productId, rating: 5, title: "t", content: "c", images: [fakeImg] },
      token: customerToken,
    })
    record([400, 422].includes(badImg.status), "A7 disguised non-image refused", `HTTP ${badImg.status}`)
    const remoteImg = await call("POST", `/store/products/${productId}/reviews`, {
      body: { product_id: productId, rating: 5, title: "t", content: "c", images: ["https://example.com/a.png"] },
      token: customerToken,
    })
    record([400, 422].includes(remoteImg.status), "A7 remote image URL refused", `HTTP ${remoteImg.status}`)
    const bigImg = "data:image/png;base64," + Buffer.alloc(6 * 1024 * 1024, 0).toString("base64")
    const tooBig = await call("POST", `/store/products/${productId}/reviews`, {
      body: { product_id: productId, rating: 5, title: "t", content: "c", images: [bigImg] },
      token: customerToken,
    })
    record([400, 413, 422].includes(tooBig.status), "A8 oversized image refused", `HTTP ${tooBig.status}`)
  } else {
    lines.push("SKIP A5/A3/A7/A8 -- R4_CUSTOMER_TOKEN not set")
  }
} catch (err) {
  lines.push(`ERROR ${err instanceof Error ? err.message : String(err)}`)
  if (outPath) writeFileSync(outPath, lines.join("\n") + "\n")
  console.log(lines.join("\n"))
  process.exit(3)
}

const failed = lines.filter((l) => l.startsWith("FAIL") || l.startsWith("ERROR")).length
lines.push(`RESULT pass=${lines.filter((l) => l.startsWith("PASS")).length} fail=${failed} skip=${lines.filter((l) => l.startsWith("SKIP")).length}`)
if (outPath) writeFileSync(outPath, lines.join("\n") + "\n")
console.log(lines.join("\n"))
process.exit(failed ? 2 : 0)
