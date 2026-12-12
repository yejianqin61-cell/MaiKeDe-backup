import { inflateRawSync } from "node:zlib"

/**
 * Dependency-free `.xlsx` reader for the Phase B2 / R-3 batch import.
 *
 * Medusa 2.23.1 only parses text CSV (`@medusajs/core-flows` -> csvtojson) and
 * the workspace has no spreadsheet library installed. Instead of adding one,
 * this reads the first worksheet that looks like a product sheet straight out
 * of the OpenXML zip container using Node's built-in zlib, and returns CSV text
 * with the native template column names so the existing CSV pipeline and all of
 * its assertions stay untouched.
 *
 * Rows are joined with LF only: the native parser keeps a trailing CR attached
 * to the last cell of every CRLF line, which stored `usd\r` as a price currency
 * code (see docs/tasks/phase-b2/excel-import-run.md).
 *
 * Supported: shared strings, inline strings, plain/text/number cells, any row
 * and column order, empty cells, a title row above the header.
 * Not supported: formulas (their cached value is used), dates (raw serial
 * number), styles, and row gaps (empty rows are dropped).
 */

const END_OF_CENTRAL_DIRECTORY = 0x06054b50
const CENTRAL_DIRECTORY_ENTRY = 0x02014b50
const LOCAL_FILE_HEADER = 0x04034b50
const MAX_COMMENT_LENGTH = 65_535
const MAX_ZIP_ENTRIES = 1_024
const MAX_XML_ENTRY_BYTES = 16 * 1024 * 1024
const MAX_TOTAL_XML_BYTES = 32 * 1024 * 1024
const MAX_WORKSHEET_COLUMNS = 512
const MAX_WORKSHEET_ROWS = 50_000

type ZipEntry = {
  name: string
  method: number
  compressedSize: number
  localOffset: number
}

export type XlsxDecoded = {
  csv: string
  sheet: string
  rows: number
  columns: string[]
}

const findEndOfCentralDirectory = (buffer: Buffer): number => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error(
      "not an .xlsx/.zip container: end of central directory not found"
    )
  }
  const lowest = Math.max(0, buffer.length - 22 - MAX_COMMENT_LENGTH)
  for (let offset = buffer.length - 22; offset >= lowest; offset--) {
    if (buffer.readUInt32LE(offset) === END_OF_CENTRAL_DIRECTORY) {
      return offset
    }
  }
  throw new Error(
    "not an .xlsx/.zip container: end of central directory not found"
  )
}

const isSafeZipEntryName = (name: string): boolean => {
  if (!name || name.length > 512 || /[\u0000-\u001f\u007f\\]/.test(name)) {
    return false
  }
  if (name.startsWith("/")) return false
  const segments = name.split("/")
  return !segments.some((seg) => seg === ".." || seg === ".")
}

const readCentralDirectory = (buffer: Buffer): Map<string, ZipEntry> => {
  const end = findEndOfCentralDirectory(buffer)
  const entryCount = buffer.readUInt16LE(end + 10)
  if (entryCount > MAX_ZIP_ENTRIES) {
    throw new Error("corrupt .xlsx container: excessive zip entry count")
  }
  let offset = buffer.readUInt32LE(end + 16)
  const entries = new Map<string, ZipEntry>()

  for (let index = 0; index < entryCount; index++) {
    if (offset < 0 || offset + 46 > end) {
      throw new Error("corrupt .xlsx container: central directory out of bounds")
    }
    if (buffer.readUInt32LE(offset) !== CENTRAL_DIRECTORY_ENTRY) {
      throw new Error("corrupt .xlsx container: bad central directory entry")
    }
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const nextOffset = offset + 46 + nameLength + extraLength + commentLength
    if (nextOffset > end) {
      throw new Error("corrupt .xlsx container: truncated central directory entry")
    }
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength)
    if (!isSafeZipEntryName(name)) {
      throw new Error("corrupt .xlsx container: unsafe zip entry path")
    }
    entries.set(name, { name, method, compressedSize, localOffset })
    offset = nextOffset
  }

  return entries
}

const readEntry = (
  buffer: Buffer,
  entry: ZipEntry,
  budget: { remainingBytes: number }
): Buffer => {
  if (entry.localOffset < 0 || entry.localOffset + 30 > buffer.length) {
    throw new Error(
      `corrupt .xlsx container: local file header out of bounds for ${entry.name}`
    )
  }
  if (buffer.readUInt32LE(entry.localOffset) !== LOCAL_FILE_HEADER) {
    throw new Error(
      `corrupt .xlsx container: bad local file header for ${entry.name}`
    )
  }
  if (entry.compressedSize > MAX_XML_ENTRY_BYTES) {
    throw new Error(
      `corrupt .xlsx container: compressed entry exceeds limit in ${entry.name}`
    )
  }
  const nameLength = buffer.readUInt16LE(entry.localOffset + 26)
  const extraLength = buffer.readUInt16LE(entry.localOffset + 28)
  const start = entry.localOffset + 30 + nameLength + extraLength
  const finish = start + entry.compressedSize
  if (start < 0 || finish > buffer.length) {
    throw new Error(
      `corrupt .xlsx container: truncated entry payload for ${entry.name}`
    )
  }
  const data = buffer.subarray(start, finish)
  const maxAllowed = Math.min(MAX_XML_ENTRY_BYTES, budget.remainingBytes)
  let decoded: Buffer
  if (entry.method === 0) {
    if (data.length > maxAllowed) {
      throw new Error(`workbook XML exceeds size limit in ${entry.name}`)
    }
    decoded = data
  } else if (entry.method === 8) {
    decoded = inflateRawSync(data, { maxOutputLength: maxAllowed })
  } else {
    throw new Error(
      `unsupported compression method ${entry.method} in ${entry.name}`
    )
  }
  budget.remainingBytes -= decoded.length
  return decoded
}

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
}

const decodeXmlCodePoint = (codePoint: number, fallback: string): string => {
  if (
    !Number.isInteger(codePoint) ||
    codePoint < 0x01 ||
    codePoint > 0x10ffff ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return fallback
  }
  return String.fromCodePoint(codePoint)
}

const decodeXml = (value: string): string =>
  value.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g,
    (match: string, entity: string) => {
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        return decodeXmlCodePoint(parseInt(entity.slice(2), 16), match)
      }
      if (entity.startsWith("#")) {
        return decodeXmlCodePoint(parseInt(entity.slice(1), 10), match)
      }
      return XML_ENTITIES[entity] ?? match
    }
  )

const textContent = (xml: string): string => decodeXml(xml.replace(/<[^>]*>/g, ""))

const readSharedStrings = (
  buffer: Buffer,
  entries: Map<string, ZipEntry>,
  budget: { remainingBytes: number }
): string[] => {
  const entry = entries.get("xl/sharedStrings.xml")
  if (!entry) {
    return []
  }
  const xml = readEntry(buffer, entry, budget).toString("utf8")
  const strings: string[] = []
  for (const match of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    strings.push(textContent(match[1]))
  }
  return strings
}

const columnIndexOf = (reference: string): number => {
  const letters = /^([A-Z]+)[0-9]+$/.exec(reference)?.[1]
  if (!letters) {
    return -1
  }
  if (letters.length > 3) {
    throw new Error(`worksheet cell ${reference} exceeds maximum column limit`)
  }
  let index = 0
  for (const letter of letters) {
    index = index * 26 + (letter.charCodeAt(0) - 64)
  }
  const zeroBased = index - 1
  if (zeroBased >= MAX_WORKSHEET_COLUMNS) {
    throw new Error(`worksheet cell ${reference} exceeds maximum column limit`)
  }
  return zeroBased
}

const parseRow = (rowXml: string, sharedStrings: string[]): string[] => {
  const row: string[] = []
  for (const match of rowXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attributes = match[1] ?? ""
    const body = match[2] ?? ""
    const reference = /\br="([A-Z]+[0-9]+)"/.exec(attributes)?.[1] ?? ""
    const column = columnIndexOf(reference)
    if (column < 0) {
      continue
    }
    const type = /\bt="([^"]+)"/.exec(attributes)?.[1] ?? ""
    let value = ""
    if (type === "inlineStr") {
      const inline = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body)
      value = inline ? textContent(inline[1]) : ""
    } else {
      const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? ""
      if (type === "s") {
        const trimmedIndex = raw.trim()
        value = /^\d+$/.test(trimmedIndex)
          ? (sharedStrings[Number(trimmedIndex)] ?? "")
          : ""
      } else {
        value = decodeXml(raw)
      }
    }
    while (row.length < column) {
      row.push("")
    }
    row[column] = value
  }
  return row
}

const parseSheet = (xml: string, sharedStrings: string[]): string[][] => {
  const rows: string[][] = []
  for (const match of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    if (rows.length >= MAX_WORKSHEET_ROWS) {
      throw new Error("worksheet exceeds maximum row limit")
    }
    rows.push(parseRow(match[1], sharedStrings))
  }
  return rows
}

const csvCell = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value

const toCsv = (rows: string[][]): string =>
  rows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n"

const sheetOrder = (name: string): number =>
  Number(/(\d+)\.xml$/.exec(name)?.[1] ?? 0)

export const xlsxToCsv = (buffer: Buffer, sourceName: string): XlsxDecoded => {
  const budget = { remainingBytes: MAX_TOTAL_XML_BYTES }
  const entries = readCentralDirectory(buffer)
  const sharedStrings = readSharedStrings(buffer, entries, budget)
  const sheets = [...entries.keys()]
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort((left, right) => sheetOrder(left) - sheetOrder(right))

  if (!sheets.length) {
    throw new Error(`${sourceName}: no worksheet found in the workbook`)
  }

  for (const sheet of sheets) {
    const entry = entries.get(sheet)
    if (!entry) {
      continue
    }
    const xml = readEntry(buffer, entry, budget)
      .toString("utf8")
      .replace(/^\uFEFF/, "")
    const rows = parseSheet(xml, sharedStrings)
    const headerIndex = rows.findIndex((row) =>
      row.some((cell) => cell.trim().toLowerCase() === "product handle")
    )
    if (headerIndex < 0) {
      continue
    }
    const header = rows[headerIndex].map((cell) => cell.trim())
    const width = header.length
    const data = rows
      .slice(headerIndex + 1)
      .filter((row) => row.some((cell) => cell.trim() !== ""))
      .map((row) => {
        const padded = row.slice(0, width)
        while (padded.length < width) {
          padded.push("")
        }
        return padded
      })

    return {
      csv: toCsv([header, ...data]),
      sheet,
      rows: data.length,
      columns: header.filter((column) => column !== ""),
    }
  }

  throw new Error(
    `${sourceName}: no worksheet has a "Product Handle" header row`
  )
}
