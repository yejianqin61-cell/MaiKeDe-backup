const path = require("node:path")
const fs = require("node:fs")
const OUT = "C:\\Users\\USER\\AppData\\Local\\Temp\\mkb2\\parsecheck.txt"
const out = []
const W = (s) => out.push(typeof s === "string" ? s : JSON.stringify(s, null, 2))

try {
  const dist = path.dirname(require.resolve("@medusajs/core-flows"))
  const { convertCsvToJson } = require(path.join(dist, "product/utils/csvtojson"))
  const { normalizeV1Products } = require(path.join(dist, "product/helpers/normalize-v1-import"))
  const { normalizeForImport } = require(path.join(dist, "product/helpers/normalize-for-import"))

  const header = [
    "Product Handle",
    "Product Title",
    "Product Description",
    "Product Status",
    "Product Metadata",
    "Product Category 1",
    "Product Category 2",
    "Variant Title",
    "Variant SKU",
    "Variant Option 1 Name",
    "Variant Option 1 Value",
    "Variant Price USD",
  ].join(",")
  const meta = JSON.stringify({
    description_en: "Lightweight sample jacket.",
    description_zh: "轻量样品外套。",
  }).replaceAll('"', '""')
  const row = (size) =>
    `maikede-b2-fixture,Fixture Jacket,Lightweight sample jacket.,draft,"${meta}",pcat_parent,pcat_child,Jacket ${size},MKD-B2-${size},Size,${size},29.99`
  const csv = [header, row("M"), row("L")].join("\n")

  const parsedRows = convertCsvToJson(csv)
  W("== rows after csv2json ==")
  W(parsedRows[0])
  W("typeof Product Metadata: " + typeof parsedRows[0]["Product Metadata"])

  const v1 = normalizeV1Products(parsedRows, {
    productTypes: [],
    productCollections: [],
    salesChannels: [],
    shippingProfiles: [],
  })
  W("== after normalizeV1Products ==")
  W(v1[0]["Product Metadata"])

  const normalized = normalizeForImport(v1, { regions: [], tags: [] })
  W("== normalized DTO ==")
  W(normalized)

  fs.writeFileSync(OUT, out.join("\r\n"), "utf8")
} catch (e) {
  out.push("ERROR: " + e.stack)
  fs.writeFileSync(OUT, out.join("\r\n"), "utf8")
}
