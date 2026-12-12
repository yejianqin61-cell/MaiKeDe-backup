// Attached with node --require at server start. Records which configuration
// file the backend actually used for the database, redacting credentials, so
// "the server authenticated with the wrong URL" can be told apart from "the
// database rejected the account".
const fs = require("node:fs")
const out = "C:/Users/USER/Desktop/MaikeDe/mcp-results/r4-envdiag.txt"
const lines = []
const redact = (v) => (typeof v === "string" ? v.replace(/:\/\/[^@]*@/, "://***@") : v)
lines.push("hook-loaded cwd=" + process.cwd())
lines.push("DATABASE_URL(env)=" + redact(process.env.DATABASE_URL || "(unset)"))
for (const f of ["env.txt", ".env", ".env.development", ".env.local", ".env.development.local"]) {
  const p = process.cwd() + "\\" + f
  lines.push(`file ${f} exists=${fs.existsSync(p)}`)
}
try {
  const utils = require("C:/Users/USER/Desktop/MaikeDe/maikede-backend/node_modules/@medusajs/framework/dist/utils/index.js")
  utils.loadEnv("development", process.cwd())
  lines.push("after loadEnv DATABASE_URL=" + redact(process.env.DATABASE_URL || "(unset)"))
} catch (e) {
  lines.push("loadEnv ERR " + e.message)
}
fs.writeFileSync(out, lines.join("\n") + "\n")
