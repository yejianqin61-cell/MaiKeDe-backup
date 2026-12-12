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

  it("rejects non-zip or truncated workbook buffers cleanly", () => {
    expect(() => xlsxToCsv(Buffer.from("not-a-zip-file"), "invalid.xlsx")).toThrow(/not an \.xlsx\/\.zip/i)
  })
})
