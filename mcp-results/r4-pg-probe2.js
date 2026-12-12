const { Client } = require("C:/Users/USER/Desktop/MaikeDe/maikede-backend/node_modules/pg")
const fs = require("node:fs")
const out = "C:/Users/USER/Desktop/MaikeDe/mcp-results/r4-pg-node2.txt"
const log = []
async function tryConnect(label, cfg) {
  const c = new Client({ ...cfg, connectionTimeoutMillis: 8000 })
  try {
    await c.connect()
    const r = await c.query("select current_user, current_database()")
    log.push(`${label} OK ${JSON.stringify(r.rows[0])}`)
    await c.end()
    return true
  } catch (e) {
    log.push(`${label} ERR ${e.code || ""} ${e.message}`)
    try { await c.end() } catch {}
    return false
  }
}
;(async () => {
  const pw = "medusa"
  const db = "medusa_r4_acceptance"
  const ok =
    (await tryConnect("ipv4", { host: "127.0.0.1", port: 55435, user: "medusa", password: pw, database: db })) ||
    (await tryConnect("localhost", { host: "localhost", port: 55435, user: "medusa", password: pw, database: db })) ||
    (await tryConnect("url", { connectionString: `postgres://medusa:${pw}@127.0.0.1:55435/${db}` }))
  log.push(`any=${ok}`)
  fs.writeFileSync(out, log.join("\n") + "\n")
})()
