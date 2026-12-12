/* Independent round-trip check of the exported CSV produced by the backend script.
 * Parses the export with Medusa's own CSV reader and asserts the acceptance facts:
 * 2 products, M/L per product, two category ids each, bilingual metadata.
 * Read-only; prints a JSON verdict and exits 1 on any failed expectation.
 */
const fs = require("node:fs")
const path = require("node:path")

const backendRoot = path.resolve(__dirname, "..")
const coreFlowsDist = path.dirname(
  require.resolve("@medusajs/core-flows", { paths: [backendRoot] })
)
const {
  convertCsvToJson,
} = require(path.join(coreFlowsDist, "product/utils/csvtojson"))

const file = process.env.B2X_EXPORT
if (!file) {
  console.error("B2X_EXPORT not set")
  process.exit(2)
}
const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")
const rows = convertCsvToJson(text)
const failures = []

const byHandle = new Map()
for (const row of rows) {
  const handle = row["Product Handle"]
  if (!handle) {
    failures.push("a row has no Product Handle")
    continue
  }
  if (!byHandle.has(handle)) byHandle.set(handle, [])
  byHandle.get(handle).push(row)
}

if (rows.length !== 4) failures.push(`expected 4 exported rows, got ${rows.length}`)
if (byHandle.size !== 2) failures.push(`expected 2 handles, got ${byHandle.size}`)

const seenSkus = []
const perHandle = []
for (const [handle, group] of byHandle) {
  const skus = group.map((r) => r["Variant Sku"]).sort()
  seenSkus.push(...skus)
  const catIds = new Set()
  for (const n of ["Product Category 1", "Product Category 2"]) {
    if (group[0][n]) catIds.add(group[0][n])
  }
  const meta = group[0]["Product Metadata"]
  let parsedMeta = meta
  if (typeof meta === "string") {
    try {
      parsedMeta = JSON.parse(meta)
    } catch {
      failures.push(`${handle}: Product Metadata is not valid JSON`)
    }
  }
  const metaOk =
    parsedMeta &&
    parsedMeta.description_en &&
    parsedMeta.description_zh &&
    parsedMeta.title_zh
  if (!metaOk) failures.push(`${handle}: bilingual metadata incomplete`)
  if (skus.length !== 2) failures.push(`${handle}: expected 2 variants, got ${skus.length}`)
  const sizes = skus.map((s) => s.split("-").pop()).sort().join(",")
  if (sizes !== "L,M") failures.push(`${handle}: expected M/L variants, got ${sizes}`)
  if (catIds.size !== 2) failures.push(`${handle}: expected 2 distinct categories, got ${catIds.size}`)
  perHandle.push({
    handle,
    skus,
    categories: Array.from(catIds),
    metadataKeys: parsedMeta ? Object.keys(parsedMeta).sort() : null,
    title_zh: parsedMeta && parsedMeta.title_zh,
  })
}

console.log(
  "B2X_ROUNDTRIP " +
    JSON.stringify(
      {
        file: path.basename(file),
        rows: rows.length,
        handles: Array.from(byHandle.keys()).sort(),
        perHandle,
        failures,
      },
      null,
      2
    )
)
process.exit(failures.length ? 1 : 0)
