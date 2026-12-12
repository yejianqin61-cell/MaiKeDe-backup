const out = []
const W = (s) => out.push(String(s))
const path = require("node:path")
const fs = require("node:fs")
const OUT = "C:\\Users\\USER\\AppData\\Local\\Temp\\mkb2\\probe3.txt"

try {
  const cf = require.resolve("@medusajs/core-flows")
  W("core-flows entry: " + cf)
  const cfRoot = path.dirname(cf)
  W("core-flows dist entries (top):")
  W(fs.readdirSync(cfRoot).join("\n"))
  const dirs = ["product", "product/helpers", "product/workflows", "product/steps", "product/utils"]
  for (const d of dirs) {
    W("--- " + d + " ---")
    try { W(fs.readdirSync(path.join(cfRoot, d)).join("\n")) } catch (e) { W("none: " + e.message) }
  }

  const flows = require("@medusajs/core-flows")
  const keys = Object.keys(flows)
  W("exports with 'roduct':")
  W(keys.filter((k) => k.includes("roduct")).join("\n"))
  W("exports with csv:")
  W(keys.filter((k) => /csv/i.test(k)).join("\n"))
  W("normalizeForExport present: " + ("normalizeForExport" in flows))

  const medusaEntry = require.resolve("@medusajs/medusa")
  W("medusa entry: " + medusaEntry)
  const medusaRoot = path.dirname(medusaEntry)
  const walk = (p, depth) => {
    if (depth > 2) return
    let items = []
    try { items = fs.readdirSync(p, { withFileTypes: true }) } catch (e) { return }
    for (const it of items) {
      const full = path.join(p, it.name)
      const rel = full.slice(medusaRoot.length + 1)
      if (it.isDirectory()) { W("dir  " + rel); walk(full, depth + 1) } else W("file " + rel)
    }
  }
  walk(path.join(medusaRoot, "api", "admin", "products"), 0)
} catch (e) {
  W("ERROR: " + e.stack)
}
fs.writeFileSync(OUT, out.join("\r\n"), "utf8")
