const fs = require("node:fs")
const path = require("node:path")

const out = path.join(__dirname, "b2-excel-sample.tsv")

const header = [
  "Product Handle",
  "Product Title",
  "Product Subtitle",
  "Product Description",
  "Product Status",
  "Product Thumbnail",
  "Product Weight",
  "Product Length",
  "Product Width",
  "Product Height",
  "Product HS Code",
  "Product Origin Country",
  "Product Material",
  "Product Discountable",
  "Product Metadata",
  "Product Category 1",
  "Product Category 2",
  "Product Tag 1",
  "Variant Title",
  "Variant SKU",
  "Variant Barcode",
  "Variant Manage Inventory",
  "Variant Allow Backorder",
  "Variant Weight",
  "Variant Option 1 Name",
  "Variant Option 1 Value",
  "Variant Price USD",
]

const products = [
  {
    handle: "maikede-b2xe-drift-jacket",
    title: "Drift Field Jacket",
    titleZh: "漂移野外夹克",
    description: "Lightweight sample trail jacket.",
    descriptionZh: "轻量样品越野外套。",
    skuBase: "MKD-B2XE-DRF",
    price: "34.50",
    metadata: {
      title_en: "Drift Field Jacket",
      title_zh: "漂移野外夹克",
      description_en: "Lightweight sample trail jacket.",
      description_zh: "轻量样品越野外套。",
      certification_type: "OEKO-TEX",
      certification_number: "B2-SAMPLE-0001",
    },
  },
  {
    handle: "maikede-b2xe-orbit-overshirt",
    title: "Orbit Overshirt",
    titleZh: "轨道样品衬衫",
    description: "Cotton sample overshirt.",
    descriptionZh: "棉质样品衬衫。",
    skuBase: "MKD-B2XE-ORB",
    price: "24.00",
    metadata: {
      title_en: "Orbit Overshirt",
      title_zh: "轨道样品衬衫",
      description_en: "Cotton sample overshirt.",
      description_zh: "棉质样品衬衫。",
    },
  },
]

const rows = []
for (const product of products) {
  for (const size of ["M", "L"]) {
    const row = [
      product.handle,
      product.title,
      "",
      product.description,
      "published",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      JSON.stringify(product.metadata),
      "{{category:Workwear}}",
      "{{category:Jackets}}",
      "",
      `${product.title} ${size}`,
      `${product.skuBase}-${size}`,
      "",
      "",
      "",
      "",
      "Size",
      size,
      product.price,
    ]
    if (row.length !== header.length) {
      throw new Error(`row width ${row.length} != header width ${header.length}`)
    }
    if (row.some((cell) => cell.includes("\t") || cell.includes("\n"))) {
      throw new Error("tab or newline inside a cell")
    }
    rows.push(row.join("\t"))
  }
}

fs.writeFileSync(out, [header.join("\t"), ...rows].join("\n") + "\n", "utf8")
console.log(
  JSON.stringify({
    file: out,
    columns: header.length,
    rows: rows.length,
    handles: products.map((product) => product.handle),
  })
)
