// Live R-4 probe against the running backend (default 127.0.0.1:9100).
// Uses ONLY public, non-secret config from the repo:
//   R4_BASE        default http://127.0.0.1:9100
//   R4_EMAIL_PASS  optional; if set, signs in that customer and runs A3/A4/A5/A7/A8
// Writes PASS/FAIL/SKIP lines, then RESULT.
import { execFileSync } from "node:child_process"
import { writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const base = (process.env.R4_BASE || "http://127.0.0.1:9100").replace(/\/+$/, "")
const outPath = process.env.R4_OUT || ""
const lines = []
const record = (ok, label, detail = "") => lines.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? " -> " + detail : ""}`)
const skip = (label, why) => lines.push(`SKIP ${label} -- ${why}`)

async function call(method, path, { body, token, headers = {} } = {}) {
  const h = { "content-type": "application/json", ...headers }
  if (token) h.authorization = `Bearer ${token}`
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await r.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { json = null }
  return { status: r.status, json, text }
}

// Publishable key and a real product id come from the store, not from secrets.
async function discover() {
  const r = await fetch(base + "/store/products")
  const t = await r.text()
  let j = null
  try { j = JSON.parse(t) } catch { j = null }
  const fromError = /publishable[^"]*api[^"]*key[^"]*[:=]\s*"(pk_[A-Za-z0-9]+)"/i.exec(t)?.[1] || /(pk_[A-Za-z0-9]{20,})/.exec(t)?.[1]
  return { status: r.status, body: j, hintedKey: fromError }
}

try {
  const health = await call("GET", "/health")
  record(health.status === 200, "M0 backend health", `HTTP ${health.status}`)

  const disc = await discover()
  let pk = process.env.R4_PK || disc.hintedKey || ""
  let productIds = (disc.body?.products ?? []).map((p) => p.id)

  if (!productIds.length) {
    // Store needs the publishable key first; read the enabled key from the DB (non-secret, publishable by design).
    try {
      const psql = execFileSync("cmd", ["/c", "npx medusa exec scripts/print-pk.mjs"], { encoding: "utf8", timeout: 120000 })
      lines.push(`INFO print-pk: ${psql.trim().slice(0, 200)}`)
    } catch (e) {
      lines.push(`INFO print-pk failed: ${(e.stdout || e.message || "").slice(0, 300)}`)
    }
  }
  record(pk.length > 0, "M2 publishable key available", pk ? pk.slice(0, 8) + "…" : "none found (set R4_PK)")
  productIds = productIds.length ? productIds : (process.env.R4_PRODUCT_ID ? [process.env.R4_PRODUCT_ID] : [])
  const productId = productIds[0] || ""
  const listNoKey = await fetch(base + `/store/products/${productId || "x"}/reviews`)
  record(listNoKey.status !== 404, "M1 review list route mounted", `no-key GET -> HTTP ${listNoKey.status}`)
  if (!productId) {
    lines.push("INFO no product id available; public read checks need R4_PRODUCT_ID")
  } else {
    const list = await call("GET", `/store/products/${productId}/reviews?limit=10`)
    record(list.status === 200, "A9 public review list 200", `HTTP ${list.status}`)
    const lowText = (list.text || "").toLowerCase()
    const leaks = ["email", "_hash", "access_key", "password", "cus_"].filter((k) => lowText.includes(k))
    record(leaks.length === 0, "A9 review list leaks no private fields", leaks.length ? leaks.join(",") : "none")

    const qlist = await call("GET", `/store/questions?product_id=${encodeURIComponent(productId)}`)
    record(qlist.status === 200, "A11 public question list 200", `HTTP ${qlist.status}`)
    record(!/asker/i.test(qlist.text || ""), "A11 question list exposes no asker identity", /asker/i.test(qlist.text || "") ? "asker present" : "none")
    record(Array.isArray(qlist.json?.questions), "A11 question list shape", Array.isArray(qlist.json?.questions) ? "questions[]" : "missing")

    const qText = `R-4 probe question ${Date.now()}`
    const qPost = await call("POST", "/store/questions", { body: { product_id: productId, question: qText } })
    record([200, 201].includes(qPost.status), "A10 guest submits a question", `HTTP ${qPost.status}`)
    const after = await call("GET", `/store/questions?product_id=${encodeURIComponent(productId)}`)
    record((after.json?.questions ?? []).some((q) => q.question === qText), "A11 submitted question publicly readable", `${(after.json?.questions ?? []).length} question(s)`)
    const forged = await call("POST", "/store/questions", { body: { product_id: productId, question: qText + " y", asker_id: "cus_probe" } })
    record([400, 422].includes(forged.status), "A10+ question body cannot set asker_id", `HTTP ${forged.status}`)
    const short = await call("POST", "/store/questions", { body: { product_id: productId, question: "hi" } })
    record([400, 422].includes(short.status), "A10+ too-short question refused", `HTTP ${short.status}`)
  }

  const anon = await call("POST", `/store/products/${productId || "x"}/reviews`, {
    body: { product_id: productId || "x", rating: 5, title: "t", content: "c" },
  })
  record([401, 403].includes(anon.status), "A4 anonymous review refused", `HTTP ${anon.status}`)

  if (process.env.R4_EMAIL_PASS) {
    // Reserved for the acceptance owner; the probe never writes passwords to disk.
    const [email, password] = process.env.R4_EMAIL_PASS.split(":")
    const login = await fetch(base + "/auth/customer/emailpass", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }),
    })
    const lj = await login.json().catch(() => null)
    const token = lj?.token || ""
    record(Boolean(token), "C0 customer sign-in", `HTTP ${login.status}`)
    if (token) {
      const b = { product_id: productId, rating: 5, title: "probe", content: "probe content" }
      const forgedHeader = await call("POST", `/store/products/${productId}/reviews`, { body: b, token, headers: { "x-customer-id": "cus_probe_forged" } })
      record([401, 403].includes(forgedHeader.status), "A5 forged x-customer-id refused", `HTTP ${forgedHeader.status}`)
      const forgedBody = await call("POST", `/store/products/${productId}/reviews`, { body: { ...b, customer_id: "cus_probe_forged" }, token })
      record([400, 422].includes(forgedBody.status), "A5 body cannot set customer_id", `HTTP ${forgedBody.status}`)
      const noOrder = await call("POST", `/store/products/${productId}/reviews`, { body: b, token })
      record([400, 403, 422].includes(noOrder.status), "A3 no matching order refused", `HTTP ${noOrder.status}`)
      const fake = await call("POST", `/store/products/${productId}/reviews`, { body: { ...b, images: ["data:image/png;base64,bm90YXBuZw=="] }, token })
      record([400, 422].includes(fake.status), "A7 disguised non-image refused", `HTTP ${fake.status}`)
    }
  } else {
    skip("A3/A5/A6/A7/A8", "R4_EMAIL_PASS not set")
  }
} catch (err) {
  lines.push(`ERROR ${err instanceof Error ? err.message : String(err)}`)
}

const failed = lines.filter((l) => l.startsWith("FAIL") || l.startsWith("ERROR")).length
lines.push(`RESULT pass=${lines.filter((l) => l.startsWith("PASS")).length} fail=${failed} skip=${lines.filter((l) => l.startsWith("SKIP")).length}`)
const text = lines.join("\n") + "\n"
if (outPath) writeFileSync(outPath, text)
console.log(text)
process.exit(failed ? 2 : 0)
