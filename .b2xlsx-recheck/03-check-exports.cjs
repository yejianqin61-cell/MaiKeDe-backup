// Independent check of the export -> re-import round trip and amount units.
// Reads only files produced by the re-check run; no DB access, no repo writes.
const fs = require("node:fs")
const path = require("node:path")

const DIR = "C:\\Users\\USER\\Desktop\\MaikeDe\\.b2xlsx-recheck"
const failures = []
const notes = []
const check = (ok, label, detail) => {
  if (!ok) failures.push({ label, detail })
  return ok
}

// --- Minimal RFC4180 parser (independent of json-2-csv) ---
const parseCsv = (text) => {
  const rows = []
  let row = []
  let field = ""
  let quoted = false
  const src = text.replace(/^\uFEFF/, "")
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++ }
      else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ",") { row.push(field); field = "" }
    else if (ch === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = "" }
    else if (ch === "\r") { /* skip bare CR outside quotes */ }
    else field += ch
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row) }
  const header = rows.shift()
  return { header, rows: rows.filter((r) => r.some((c) => c !== "")).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]]))) }
}

const exportR1 = parseCsv(fs.readFileSync(path.join(DIR, "r1-export.csv"), "utf8"))
const exportR3 = parseCsv(fs.readFileSync(path.join(DIR, "r3-export.csv"), "utf8"))
const exportR2 = parseCsv(fs.readFileSync(path.join(DIR, "r2-export.csv"), "utf8"))
const exportR7a = parseCsv(fs.readFileSync(path.join(DIR, "r7a-export.csv"), "utf8"))
const exportR7b = parseCsv(fs.readFileSync(path.join(DIR, "r7b-export.csv"), "utf8"))

check(exportR1.rows.length === 4, "export rows after own .xlsx import = 4", exportR1.rows.length)
check(exportR1.header.includes("Product Metadata"), "export keeps Product Metadata column", exportR1.header.length)

const handles = [...new Set(exportR1.rows.map((r) => r["Product Handle"]))].sort()
check(JSON.stringify(handles) === JSON.stringify(["maikede-b2xc-berth-shirt", "maikede-b2xc-gallery-coat"]), "export handles", handles)

for (const handle of handles) {
  const rows = exportR1.rows.filter((r) => r["Product Handle"] === handle)
  const skus = rows.map((r) => r["Variant Sku"]).sort()
  check(rows.length === 2 && skus.length === 2 && skus[0] !== skus[1], `two distinct SKUs for ${handle}`, skus)
  const values = rows.map((r) => r["Variant Option 1 Value"]).sort()
  check(JSON.stringify(values) === JSON.stringify(["L", "M"]), `M/L option values for ${handle}`, values)
  for (const row of rows) {
    const meta = JSON.parse(row["Product Metadata"])
    for (const key of ["title_en", "title_zh", "description_en", "description_zh"]) {
      check(Boolean(meta[key]), `${handle} ${key} present in export`, meta[key])
    }
    check(meta.title_zh && /[\u4e00-\u9fff]/.test(meta.title_zh), `${handle} title_zh is Chinese`, meta.title_zh)
    check(meta.description_zh && /[\u4e00-\u9fff]/.test(meta.description_zh), `${handle} description_zh is Chinese`, meta.description_zh)
  }
  const cat1 = new Set(rows.map((r) => r["Product Category 1"]))
  const cat2 = new Set(rows.map((r) => r["Product Category 2"]))
  check(cat1.size === 1 && cat2.size === 1 && [...cat1][0] !== [...cat2][0], `${handle} carries two distinct category ids`, [...cat1, ...cat2])
  notes.push({ handle, priceCell: rows.map((r) => r["Variant Price USD"]) })
}

// Gallery coat cert fields survive
const galleryMeta = JSON.parse(exportR1.rows.find((r) => r["Product Handle"] === "maikede-b2xc-gallery-coat")["Product Metadata"])
check(galleryMeta.certification_type === "OEKO-TEX" && galleryMeta.certification_number === "B2XC-2026-001", "certification placeholder fields survive export", galleryMeta)

// R3 (export fed back) must reproduce the same bilingual payload
const metaOf = (set, handle) => new Set(set.rows.filter((r) => r["Product Handle"] === handle).map((r) => r["Product Metadata"]))
for (const handle of handles) {
  const before = metaOf(exportR1, handle)
  const after = metaOf(exportR3, handle)
  check(before.size === 1 && after.size === 1 && [...before][0] === [...after][0], `export->re-import keeps metadata identical for ${handle}`, { before: [...before][0], after: [...after][0] })
}
check(exportR2.rows.length === 4 && exportR3.rows.length === 4, "repeat and round-trip exports still 4 rows", [exportR2.rows.length, exportR3.rows.length])
check(exportR7a.rows.length === 2 && exportR7b.rows.length === 2, "template exports 2 rows each", [exportR7a.rows.length, exportR7b.rows.length])

// Amount units: import stored usd 31.5 -> export shows what?
const amounts = {
  r1_gallery: exportR1.rows.filter((r) => r["Product Handle"] === "maikede-b2xc-gallery-coat").map((r) => r["Variant Price USD"]),
  r2_gallery: exportR2.rows.filter((r) => r["Product Handle"] === "maikede-b2xc-gallery-coat").map((r) => r["Variant Price USD"]),
  r3_gallery: exportR3.rows.filter((r) => r["Product Handle"] === "maikede-b2xc-gallery-coat").map((r) => r["Variant Price USD"]),
  r7a_template: exportR7a.rows.map((r) => r["Variant Price USD"]),
  r7b_template: exportR7b.rows.map((r) => r["Variant Price USD"]),
}

const out = { failures, notes, amounts }
fs.writeFileSync(path.join(DIR, "03-export-check.json"), JSON.stringify(out, null, 2))
console.log(JSON.stringify(out, null, 2))
