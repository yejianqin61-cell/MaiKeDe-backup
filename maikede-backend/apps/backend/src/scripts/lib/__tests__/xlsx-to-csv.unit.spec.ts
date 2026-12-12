import fs from "node:fs"
import path from "node:path"
import { xlsxToCsv } from "../xlsx-to-csv"

describe("xlsxToCsv dependency-free workbook decoder", () => {
  const fixturePath = path.resolve(
    __dirname,
    "../../../../../../../docs/tasks/phase-b2/fixtures/b2-products-import.xlsx"
  )

  it("decodes the tracked B2 product workbook to LF-only CSV without trailing carriage returns", () => {
    const buffer = fs.readFileSync(fixturePath)
    const decoded = xlsxToCsv(buffer, "b2-products-import.xlsx")
    expect(decoded.rows).toBeGreaterThan(0)
    expect(decoded.columns).toContain("Product Handle")
    expect(decoded.csv.includes("\r")).toBe(false)
    expect(decoded.csv.endsWith("\n")).toBe(true)
  })

  it("rejects non-zip, short or corrupted central-directory workbook buffers without RangeError", () => {
    expect(() => xlsxToCsv(Buffer.from("short"), "short.xlsx")).toThrow(/not an \.xlsx\/\.zip/i)
    expect(() => xlsxToCsv(Buffer.from("not-a-zip-file-with-more-than-22-bytes"), "invalid.xlsx")).toThrow(/not an \.xlsx\/\.zip/i)
    const bogusEocd = Buffer.alloc(22)
    bogusEocd.writeUInt32LE(0x06054b50, 0)
    bogusEocd.writeUInt16LE(1, 10)
    bogusEocd.writeUInt32LE(0xfffffff0, 16)
    expect(() => xlsxToCsv(bogusEocd, "corrupt.xlsx")).toThrow(/corrupt \.xlsx container/i)
  })
})
