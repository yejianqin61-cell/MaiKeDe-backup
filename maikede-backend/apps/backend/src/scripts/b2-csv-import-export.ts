import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import type { MedusaContainer } from "@medusajs/framework"
import type { CreateProductWorkflowInputDTO } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createWorkflow,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  batchProductsWorkflow,
  parseProductCsvStep,
} from "@medusajs/medusa/core-flows"
import { xlsxToCsv } from "./lib/xlsx-to-csv"

/**
 * Phase B2 / R-3 batch product import and export.
 *
 * Thin adapter around the native Medusa 2.23.1 CSV pipeline:
 * - input: `.csv` line endings are normalized; `.xlsx` is decoded to the same template CSV
 *   first (`./lib/xlsx-to-csv`, Node built-ins only, no new dependency), so the
 *   native parser sees exactly the columns it already understands.
 * - import: native `parseProductCsvStep` (csv2json -> normalizeV1Products ->
 *   normalizeForImport) wrapped in a workflow, then native
 *   `batchProductsWorkflow` to create the products.
 * - export: native `normalizeForExport` plus the native `convertJsonToCsv`
 *   serializer, with the hard-coded `delete res["Product Metadata"]` restored
 *   as a JSON cell so bilingual descriptions survive a round trip.
 *
 * The only adapter-side behaviours are: decoding `.xlsx`, resolving
 * `{{category:Name}}` tokens in the file to real category ids, defaulting sales
 * channels and shipping profile when the file omits those columns, and skipping
 * handles that already exist so a repeated run never creates a second product.
 * Assertions are derived from the input file, so any well-formed sample works.
 *
 * Line endings: the native `csv2json` splits on LF only, so a CRLF CSV used to
 * keep a trailing `\r` in the last cell of every line (the template's last
 * column is `Variant Price USD`, which silently stored `usd\r`). `readSource`
 * therefore normalizes CRLF/CR to LF for non-`.xlsx` input, while leaving
 * breaks inside quoted fields alone so multi-line descriptions keep their bytes.
 *
 * Run from `maikede-backend/apps/backend`:
 *   npx medusa exec ./src/scripts/b2-csv-import-export.ts
 * Env: B2_CSV_FILE (input .csv or .xlsx), B2_CSV_EXPORT (export .csv),
 * B2_XLSX_DECODED (optional: save the decoded CSV for evidence).
 * Existing handles are skipped. This fixture check does not update products.
 */

const REPO_ROOT = path.resolve(__dirname, "../../../../..")
const DEFAULT_CSV = path.join(
  REPO_ROOT,
  "docs/tasks/phase-b2/fixtures/b2-products-import.csv"
)
const DEFAULT_EXPORT = path.join(
  REPO_ROOT,
  "docs/tasks/phase-b2/artifacts/b2-products-export.csv"
)

// Deep paths: @medusajs/core-flows only exports its index, and the export
// helpers are not re-exported publicly.
const coreFlowsDist = path.dirname(require.resolve("@medusajs/core-flows"))
const { normalizeForExport } = require(path.join(
  coreFlowsDist,
  "product/helpers/normalize-for-export"
))
const { convertJsonToCsv } = require(path.join(
  coreFlowsDist,
  "product/utils/jsontocsv"
))
const { convertCsvToJson } = require(path.join(
  coreFlowsDist,
  "product/utils/csvtojson"
))

const parseCsvWorkflow = createWorkflow(
  "b2-parse-product-csv",
  (input: { fileContent: string }) => {
    const products = parseProductCsvStep(input.fileContent)
    return new WorkflowResponse(products)
  }
)

const EXPORT_PRODUCT_FIELDS = [
  "id",
  "handle",
  "title",
  "description",
  "status",
  "thumbnail",
  "metadata",
  "images.url",
  "tags.value",
  "categories.id",
  "sales_channels.id",
  "options.id",
  "options.title",
  "options.values.value",
  "variants.id",
  "variants.title",
  "variants.sku",
  "variants.barcode",
  "variants.ean",
  "variants.upc",
  "variants.manage_inventory",
  "variants.allow_backorder",
  "variants.weight",
  "variants.length",
  "variants.height",
  "variants.width",
  "variants.material",
  "variants.variant_rank",
  "variants.options.option_id",
  "variants.options.value",
  "variants.price_set.prices.amount",
  "variants.price_set.prices.currency_code",
  "variants.price_set.prices.price_rules.attribute",
  "variants.price_set.prices.price_rules.value",
]

type CsvProduct = CreateProductWorkflowInputDTO & { handle: string }

/**
 * Normalizes `\r\n` and lone `\r` to `\n` outside quoted fields.
 *
 * The native `csv2json` uses `\n` as its row separator and does not strip a
 * trailing `\r`, so a CRLF file (what Excel writes for "CSV UTF-8") ends up with
 * `\r` appended to the last cell of every row - i.e. `usd\r` as a price
 * currency. Breaks inside a quoted field are data, not row separators, so they
 * are copied through untouched.
 */
const normalizeCsvLineEndings = (text: string): string => {
  // ponytail: Medusa validates CSV syntax; only row breaks need normalization here.
  let normalized = ""
  let quoted = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '"') {
      // Inside a quoted field `""` is an escaped quote, not a toggle.
      if (quoted && text[index + 1] === '"') {
        normalized += '""'
        index++
        continue
      }
      quoted = !quoted
      normalized += char
      continue
    }
    if (char === "\r") {
      if (quoted) {
        normalized += char
      } else {
        normalized += "\n"
        if (text[index + 1] === "\n") {
          index++
        }
      }
      continue
    }
    normalized += char
  }
  return normalized
}
type SourceText = {
  text: string
  sheet: string | null
  rows: number
  columns: string[]
}

export default async function b2_csv_import_export({
  container,
}: {
  container: MedusaContainer
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const csvFile = process.env.B2_CSV_FILE
    ? path.resolve(process.cwd(), process.env.B2_CSV_FILE)
    : DEFAULT_CSV
  const exportFile = process.env.B2_CSV_EXPORT
    ? path.resolve(process.cwd(), process.env.B2_CSV_EXPORT)
    : DEFAULT_EXPORT

  // `.xlsx` is decoded to the native template CSV here; everything below is the
  // unchanged native CSV pipeline.
  const readSource = (file: string): SourceText => {
    const buffer = fs.readFileSync(file)
    const zipContainer =
      buffer.length > 4 && buffer.readUInt32LE(0) === 0x04034b50
    if (!/\.xlsx$/i.test(file) && !zipContainer) {
      return {
        text: normalizeCsvLineEndings(buffer.toString("utf8")),
        sheet: null,
        rows: 0,
        columns: [],
      }
    }
    const decoded = xlsxToCsv(buffer, path.basename(file))
    logger.info(
      `B2 xlsx decoded: ${JSON.stringify({
        file: path.basename(file),
        sheet: decoded.sheet,
        rows: decoded.rows,
        columns: decoded.columns,
      })}`
    )
    if (process.env.B2_XLSX_DECODED) {
      const decodedFile = path.resolve(
        process.cwd(),
        process.env.B2_XLSX_DECODED
      )
      fs.mkdirSync(path.dirname(decodedFile), { recursive: true })
      fs.writeFileSync(decodedFile, "\uFEFF" + decoded.csv, "utf8")
    }
    return {
      text: decoded.csv,
      sheet: decoded.sheet,
      rows: decoded.rows,
      columns: decoded.columns,
    }
  }

  const firstSource = readSource(csvFile)

  const { data: categories } = await query.graph({
    entity: "product_category",
    fields: ["id", "name", "parent_category_id"],
  })
  const { data: salesChannels } = await query.graph({
    entity: "sales_channel",
    fields: ["id"],
  })
  const { data: shippingProfiles } = await query.graph({
    entity: "shipping_profile",
    fields: ["id"],
  })
  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id", "name", "currency_code"],
  })
  if (!shippingProfiles.length) {
    throw new Error("cannot import products: no shipping profile exists")
  }
  if (!salesChannels.length) {
    throw new Error("cannot import products: no sales channel exists")
  }

  const resolveCategoryTokens = (csv: string) =>
    csv.replace(/\{\{category:([^}]+)\}\}/g, (_match, name: string) => {
      const wanted = name.trim().toLowerCase()
      const matches = (categories as { id: string; name: string }[]).filter(
        (category) => category.name.trim().toLowerCase() === wanted
      )
      if (matches.length !== 1) {
        throw new Error(
          `category token {{category:${name.trim()}}} matched ${matches.length} categories`
        )
      }
      return matches[0].id
    })

  const parseCsv = async (source: string, csv: string) => {
    const resolved = resolveCategoryTokens(csv.replace(/^\uFEFF/, ""))
    assert.ok(
      !resolved.includes("{{"),
      `unresolved placeholder left in ${source} before import`
    )
    const { result } = await parseCsvWorkflow(container).run({
      input: { fileContent: resolved },
    })
    const products = result as CsvProduct[]
    for (const product of products) {
      product.sales_channels = product.sales_channels?.length
        ? product.sales_channels
        : (salesChannels as { id: string }[]).map((channel) => ({ id: channel.id }))
      product.shipping_profile_id =
        product.shipping_profile_id ?? shippingProfiles[0].id
    }
    return products
  }

  const fixtureProducts = await parseCsv(csvFile, firstSource.text)
  const handles = fixtureProducts.map((product) => product.handle)
  const expectedVariants = fixtureProducts.reduce(
    (total, product) => total + (product.variants?.length ?? 0),
    0
  )
  const expectedCategories = fixtureProducts[0]?.category_ids?.length ?? 0
  assert.ok(handles.length > 0, "the input file must contain at least one product")
  assert.ok(expectedVariants > 0, "the input file must contain at least one variant")
  const parent = categories.find((category) => category.name === "Workwear")
  const child = categories.find((category) => category.name === "Jackets")
  assert.ok(parent && child, "fixture categories must exist")
  assert.equal(child.parent_category_id, parent.id, "fixture categories must be two levels")

  const runImport = async (source: string) => {
    const products = await parseCsv(source, readSource(source).text)
    const { data: existing } = await query.graph({
      entity: "product",
      fields: ["id", "handle"],
      filters: { handle: products.map((product) => product.handle) },
    })
    const existingHandles = new Set(
      (existing as { handle: string }[]).map((product) => product.handle)
    )
    // ponytail: fixture-only import skips existing handles; production updates need an explicit merge policy.
    const toCreate = products.filter(
      (product) => !existingHandles.has(product.handle)
    )
    const skippedHandles = products
      .map((product) => product.handle)
      .filter((handle) => existingHandles.has(handle))

    let created: { id: string; handle?: string }[] = []
    if (toCreate.length) {
      const { result } = await batchProductsWorkflow(container).run({
        input: { create: toCreate },
      })
      created = (result as { created?: { id: string; handle?: string }[] })
        .created ?? []
    }
    const summary = {
      source: path.basename(source),
      parsedProducts: products.length,
      toCreate: toCreate.length,
      created: created.length,
      skippedExisting: skippedHandles.length,
      skippedHandles,
    }
    logger.info(`B2 import: ${JSON.stringify(summary)}`)
    return { summary, created }
  }

  // 1. Import the source file (.csv or .xlsx).
  const first = await runImport(csvFile)

  // 2. Export with the native export helper plus the restored metadata column.
  const { data: exportedProducts } = await query.graph({
    entity: "product",
    fields: EXPORT_PRODUCT_FIELDS,
    filters: { handle: handles },
  })
  assert.equal(
    exportedProducts.length,
    handles.length,
    `expected ${handles.length} products in the database after import`
  )

  const rows = normalizeForExport(exportedProducts, { regions }) as Record<
    string,
    unknown
  >[]
  const metadataByHandle = new Map(
    (
      exportedProducts as {
        handle: string
        metadata?: Record<string, unknown>
      }[]
    ).map((product) => [product.handle, product.metadata ?? {}])
  )
  for (const row of rows) {
    const metadata = metadataByHandle.get(row["Product Handle"] as string)
    assert.ok(metadata, "every exported row must map back to a product")
    row["Product Metadata"] = JSON.stringify(metadata)
  }
  const exportCsv = convertJsonToCsv(rows)
  fs.mkdirSync(path.dirname(exportFile), { recursive: true })
  fs.writeFileSync(exportFile, exportCsv, "utf8")

  // 3. Re-import the same source inside this run: nothing new may be created.
  const second = await runImport(csvFile)
  assert.equal(
    second.summary.created,
    0,
    "repeated import must not create products"
  )
  assert.equal(
    second.summary.skippedExisting,
    handles.length,
    "repeated import must report every handle as already existing"
  )

  // 4. The exported CSV must carry bilingual metadata, both categories and both SKUs.
  const exportedRows = convertCsvToJson(
    fs.readFileSync(exportFile, "utf8")
  ) as Record<string, unknown>[]
  assert.equal(
    exportedRows.length,
    expectedVariants,
    `expected one exported row per variant (${expectedVariants})`
  )
  for (const row of exportedRows) {
    const cell = row["Product Metadata"]
    const metadata = (
      typeof cell === "string" ? JSON.parse(cell) : cell
    ) as Record<string, string>
    assert.ok(metadata?.description_en, "exported metadata lost description_en")
    assert.ok(metadata?.description_zh, "exported metadata lost description_zh")
  }
  const reparsed = await parseCsv(exportFile, fs.readFileSync(exportFile, "utf8"))
  assert.equal(
    reparsed.length,
    handles.length,
    "exported CSV must parse back to one product per handle"
  )
  for (const product of reparsed) {
    assert.ok(
      product.metadata?.description_zh,
      `re-parsed export lost description_zh for ${product.handle}`
    )
    const fixture = fixtureProducts.find(
      (candidate) => candidate.handle === product.handle
    )
    assert.equal(
      product.variants?.length,
      fixture?.variants?.length ?? 0,
      `re-parsed export lost a variant for ${product.handle}`
    )
  }

  // 5. Database totals: one product per handle, one variant per SKU.
  const { data: finalProducts } = await query.graph({
    entity: "product",
    fields: ["id", "handle", "categories.id", "metadata", "variants.sku"],
    filters: { handle: handles },
  })
  const skus = (finalProducts as { variants?: { sku?: string }[] }[]).flatMap(
    (product) => (product.variants ?? []).map((variant) => variant.sku)
  )
  assert.equal(
    finalProducts.length,
    fixtureProducts.length,
    `expected ${fixtureProducts.length} imported products`
  )
  for (const product of finalProducts) {
    assert.equal(
      product.categories?.length,
      expectedCategories,
      "imported product lost a category"
    )
    assert.deepEqual(
      product.metadata,
      fixtureProducts.find((fixture) => fixture.handle === product.handle)?.metadata,
      "imported product lost bilingual metadata"
    )
  }
  assert.equal(
    skus.length,
    expectedVariants,
    `expected ${expectedVariants} imported variants`
  )
  assert.equal(
    new Set(skus).size,
    expectedVariants,
    "expected distinct SKUs"
  )

  const summary = {
    source: {
      file: path.basename(csvFile),
      kind: firstSource.sheet ? "xlsx" : "csv",
      sheet: firstSource.sheet,
      rows: firstSource.rows,
      columns: firstSource.columns,
    },
    export: exportFile,
    handles,
    firstRun: first.summary,
    secondRun: second.summary,
    databaseProducts: finalProducts.length,
    databaseSkus: skus.sort(),
    exportedRows: exportedRows.length,
  }
  logger.info(`B2 summary: ${JSON.stringify(summary)}`)
  console.info("B2_SUMMARY " + JSON.stringify(summary))
}
