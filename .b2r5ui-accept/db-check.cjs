const fs = require("node:fs")
const path = require("node:path")
const { createRequire } = require("node:module")

const backendDir = "C:/Users/USER/Desktop/MaikeDe/maikede-backend/apps/backend"
const req = createRequire(path.join(backendDir, "package.json"))
const { Client } = req("pg")

const env = Object.fromEntries(
  fs
    .readFileSync(path.join(backendDir, ".env"), "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=")
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()]
    })
)

const mode = process.argv[2] || "list"
const arg = process.argv[3] || ""

;(async () => {
  const client = new Client({ connectionString: env.DATABASE_URL })
  await client.connect()
  if (mode === "list") {
    const all = await client.query("select count(*)::int as n from inquiry")
    console.log("TOTAL", all.rows[0].n)
    const rows = await client.query(
      `select id, status, product_id, product_title, customer_name, email, quantity,
              quote_amount, quote_currency, quote_note, length(access_key_hash) as hash_len,
              created_at
         from inquiry order by created_at desc limit 10`
    )
    for (const r of rows.rows) console.log(JSON.stringify(r))
  } else if (mode === "delete") {
    const res = await client.query("delete from inquiry where email like $1 returning id", [arg])
    console.log("DELETED", res.rowCount, res.rows.map((r) => r.id).join(","))
    const after = await client.query("select count(*)::int as n from inquiry")
    console.log("REMAINING", after.rows[0].n)
  }
  await client.end()
})().catch((e) => {
  console.error("DB_ERROR", e.message)
  process.exit(1)
})
