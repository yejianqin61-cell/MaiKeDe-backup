import fs from "node:fs"
import pg from "pg"

const env = fs.readFileSync(".env", "utf8")
const line = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="))
if (!line) throw new Error("DATABASE_URL missing")
const url = line.slice("DATABASE_URL=".length).trim()

const client = new pg.Client({ connectionString: url })
await client.connect()
const removed = await client.query(
  `delete from "inquiry" where email = $1 returning id, status, quote_amount`,
  ["r5@example.invalid"],
)
console.log("deleted", removed.rowCount, JSON.stringify(removed.rows))
const left = await client.query(`select count(*)::int as n from "inquiry"`)
console.log("inquiry rows left", left.rows[0].n)
await client.end()