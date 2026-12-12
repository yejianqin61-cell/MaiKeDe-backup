/**
 * B2 / R-6 follow-up: read-only proof that this run left nothing behind.
 * Active rows only (soft-deleted tombstones are excluded).
 *   node .b2r6fix-scratch/r6fix-leftovers.mjs <out.json>
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import pg from "pg"

const here = path.dirname(fileURLToPath(import.meta.url))
const outFile = process.argv[2] ?? path.join(here, "leftovers.json")

const env = {}
for (const line of fs.readFileSync(path.join(here, "..", ".env"), "utf8").split(/\r?\n/)) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
  if (match) {
    env[match[1]] = match[2].replace(/^"(.*)"$/, "$1")
  }
}

const db = new pg.Client({ connectionString: env.DATABASE_URL })
await db.connect()

const q = async (text, params = []) => (await db.query(text, params)).rows

const report = {
  ranAt: new Date().toISOString(),
  active: (
    await q(
      `select (select count(*) from product where deleted_at is null)::int as products,
              (select count(*) from product_variant where deleted_at is null)::int as variants,
              (select count(*) from product_category where deleted_at is null)::int as categories`
    )
  )[0],
  activeSampleProducts: (
    await q(
      `select handle, status from product
        where deleted_at is null
          and (handle like 'b2r6fix-%' or handle like 'maikede-b2r6-%')
        order by handle`
    )
  ),
  activeSampleCategories: (
    await q(
      `select name, metadata from product_category
        where deleted_at is null and name like 'B2R6FIX %'
        order by name`
    )
  ),
  categoriesCarryingARule: (
    await q(
      `select name, metadata from product_category
        where deleted_at is null and metadata ? 'required_certifications'
        order by name`
    )
  ),
  softDeletedSamples: (
    await q(
      `select count(*)::int as n from product
        where deleted_at is not null
          and (handle like 'b2r6fix-%' or handle like 'maikede-b2r6-%')`
    )
  )[0],
}

const text = JSON.stringify(report, null, 2)
fs.writeFileSync(outFile, text)
console.log(text)
await db.end()
