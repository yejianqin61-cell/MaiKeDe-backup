const fs = require("node:fs")
const path = require("node:path")

// ---------------------------------------------------------------------------
// Independent .xlsx builder for the maikede-test B2 Excel re-check.
// Deliberately does NOT share code with
// maikede-backend/apps/backend/src/scripts/lib/xlsx-to-csv.ts (that is the code
// under test). Plain zip (method 0) + inline strings, which is valid OpenXML.
// ---------------------------------------------------------------------------
const ROOT = "C:\\Users\\USER\\Desktop\\MaikeDe\\.b2xlsx-recheck"
const FIX = path.join(ROOT, "fixtures")
fs.mkdirSync(FIX, { recursive: true })

const crcTable = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()
const crc32 = (buf) => {
  let c = -1
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")

const zip = (files) => {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, content] of files) {
    const nameBuf = Buffer.from(name, "utf8")
    const data = Buffer.from(content, "utf8")
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, nameBuf, data)
    centrals.push(central, nameBuf)
    offset += 30 + nameBuf.length + data.length
  }
  const centralBuf = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralBuf.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralBuf, end])
}

const colName = (index) => {
  let s = ""
  let n = index + 1
  while (n > 0) {
    const rem = (n - 1) % 26
    s = String.fromCharCode(65 + rem) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

const sheetXml = (rows) => {
  const body = rows
    .map((row, r) => {
      const cells = row
        .map((cell, c) => {
          if (cell === undefined || cell === null || cell === "") return ""
          const ref = `${colName(c)}${r + 1}`
          if (typeof cell === "object" && cell.t === "n") return `<c r="${ref}"><v>${cell.v}</v></c>`
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(cell)}</t></is></c>`
        })
        .join("")
      return `<row r="${r + 1}">${cells}</row>`
    })
    .join("")
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`
}

const writeXlsx = (file, sheetName, rows) => {
  const parts = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": sheetXml(rows),
  }
  const buf = zip(Object.entries(parts))
  fs.writeFileSync(file, buf)
  return { file, bytes: buf.length, magic: buf.subarray(0, 4).toString("hex") }
}

const TEMPLATE_HEADER = [
  "Product Handle", "Product Title", "Product Subtitle", "Product Description", "Product Status",
  "Product Thumbnail", "Product Weight", "Product Length", "Product Width", "Product Height",
  "Product HS Code", "Product Origin Country", "Product Material", "Product Discountable",
  "Product Metadata", "Product Category 1", "Product Category 2", "Product Tag 1",
  "Variant Title", "Variant SKU", "Variant Barcode", "Variant Manage Inventory",
  "Variant Allow Backorder", "Variant Weight", "Variant Option 1 Name", "Variant Option 1 Value",
  "Variant Price USD",
]

const meta = (en, zh, cert) =>
  JSON.stringify({
    title_en: en,
    title_zh: zh,
    description_en: `${en} sample description.`,
    description_zh: `${zh}样品说明。`,
    certification_type: cert ? "OEKO-TEX" : "",
    certification_number: cert ? cert : "",
    certification_valid_until: cert ? "2027-12-31" : "",
  })

const variantRows = (spec, parentId, childId) => {
  const rows = []
  for (const size of ["M", "L"]) {
    rows.push({
      "Product Handle": spec.handle,
      "Product Title": spec.title,
      "Product Subtitle": spec.subtitle ?? "",
      "Product Description": spec.description ?? `${spec.title} sample description.`,
      "Product Status": "draft",
      "Product Metadata": meta(spec.title, spec.zh, spec.cert),
      "Product Category 1": parentId,
      "Product Category 2": childId,
      "Variant Title": `${spec.title} ${size}`,
      "Variant SKU": `${spec.sku}-${size}`,
      "Variant Manage Inventory": "false",
      "Variant Allow Backorder": "false",
      "Variant Option 1 Name": "Size",
      "Variant Option 1 Value": size,
      "Variant Price USD": { t: "n", v: spec.price },
    })
  }
  return rows
}

const toMatrix = (header, objects) => [
  header,
  ...objects.map((obj) => header.map((col) => (obj[col] === undefined ? "" : obj[col]))),
]

const csvCell = (value) => {
  if (value === undefined || value === null) return ""
  if (typeof value === "object") return String(value.v)
  const s = String(value)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const toCsv = (header, objects) =>
  [header, ...objects.map((obj) => header.map((col) => csvCell(obj[col])))].map((row) => row.join(",")).join("\n") + "\n"

const parentId = process.argv[2]
const childId = process.argv[3]
if (!parentId || !childId) {
  console.error("usage: node 01-build-own-xlsx.cjs <parentCategoryId> <childCategoryId>")
  process.exit(2)
}

const results = []

const happy = [
  ...variantRows({ handle: "maikede-b2xc-gallery-coat", title: "Gallery Coat", zh: "画廊外套", sku: "MKD-B2XC-GAL", price: 31.5, cert: "B2XC-2026-001" }, parentId, childId),
  ...variantRows({ handle: "maikede-b2xc-berth-shirt", title: "Berth Shirt", zh: "泊位衬衫", sku: "MKD-B2XC-BTH", price: 22 }, parentId, childId),
]
results.push(writeXlsx(path.join(FIX, "b2xc-own.xlsx"), "Products", toMatrix(TEMPLATE_HEADER, happy)))

const reorderedHeader = [
  "Variant SKU", "Product Metadata", "Product Handle", "Variant Price USD", "Product Title",
  "Product Category 2", "Product Category 1", "Variant Option 1 Value", "Variant Option 1 Name",
  "Variant Title", "Product Status", "Product Subtitle",
]
const reordered = [
  ...variantRows({ handle: "maikede-b2xc-dock-vest", title: "Dock Vest", zh: "码头马甲", sku: "MKD-B2XC-DCK", price: 18.5, subtitle: "dock vest  " }, parentId, childId),
]
results.push(
  writeXlsx(path.join(FIX, "b2xc-reordered.xlsx"), "Product Import", [
    ["B2 catalog upload - catalog team"],
    [],
    ...toMatrix(reorderedHeader, reordered),
  ])
)

const multiline = [
  ...variantRows({ handle: "maikede-b2xc-lantern-pant", title: "Lantern Pant", zh: "灯笼长裤", sku: "MKD-B2XC-LNT", price: 26, description: "Lantern Pant line one.\r\nline two." }, parentId, childId),
]
results.push(writeXlsx(path.join(FIX, "b2xc-multiline.xlsx"), "Products", toMatrix(TEMPLATE_HEADER, multiline)))

const crlfSpec = [
  ...variantRows({ handle: "maikede-b2xc-crlf-coat", title: "Crlf Coat", zh: "回车外套", sku: "MKD-B2XC-CRL", price: 27 }, parentId, childId),
]
const crlfCsv = path.join(FIX, "b2xc-crlf-lf.csv")
fs.writeFileSync(crlfCsv, toCsv(TEMPLATE_HEADER, crlfSpec), "utf8")
results.push({ file: crlfCsv, bytes: fs.statSync(crlfCsv).size, magic: "text" })

results.push(writeXlsx(path.join(FIX, "b2xc-no-handle.xlsx"), "Notes", [["hello"], ["world"]]))

fs.writeFileSync(path.join(FIX, "build.json"), JSON.stringify({ templateHeader: TEMPLATE_HEADER, parentId, childId, results }, null, 2))
console.log(JSON.stringify({ templateColumns: TEMPLATE_HEADER.length, results }, null, 2))