/* Repro probe: what does the native Medusa CSV parser do with .xlsx bytes?
 * ASCII-only output so it survives any console codepage.
 */
const fs = require("node:fs")
const path = require("node:path")

const backendRoot = path.resolve(__dirname, "..")
const coreFlowsDist = path.dirname(
  require.resolve("@medusajs/core-flows", { paths: [backendRoot] })
)
const { convertCsvToJson } = require(path.join(coreFlowsDist, "product/utils/csvtojson"))

const ascii = (s) =>
  String(s).replace(/[^\x20-\x7e]/g, (ch) => "<U+" + ch.codePointAt(0).toString(16).toUpperCase() + ">")

const inputs = { xlsx: process.env.B2X_XLSX, csv_utf8_bom: process.env.B2X_CSV }
const verdict = {}

for (const [label, file] of Object.entries(inputs)) {
  if (!file) continue
  const raw = fs.readFileSync(file)
  const head = raw.subarray(0, 4).toString("hex")
  let rows = null
  let error = null
  try {
    rows = convertCsvToJson(raw.toString("utf8"))
  } catch (e) {
    error = String(e && e.message)
  }
  const keys = rows && rows[0] ? Object.keys(rows[0]) : []
  verdict[label] = {
    file: path.basename(file),
    bytes: raw.length,
    first4BytesHex: head,
    isZipContainer: head === "504b0304",
    parsedRows: Array.isArray(rows) ? rows.length : null,
    firstRowKeyCount: keys.length,
    firstRowHasProductHandle: keys.some((k) => k.replace(/^\uFEFF/, "") === "Product Handle"),
    firstRowKeySample: keys.slice(0, 3).map(ascii),
    error,
  }
}

console.log("B2X_PARSE_PROBE " + JSON.stringify(verdict))
