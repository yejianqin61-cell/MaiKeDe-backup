import { readFileSync } from "node:fs"
const src = readFileSync(process.argv[2], "utf8")
const lines = src.split(/\r?\n/)
const out = []
for (const l of lines) {
  if (/^const (prod|region|service|ship|full)Request/.test(l)) continue
  if (/^\s+(required_fields|idempotency_key|fields):/.test(l) && out.length && /^\s+resource:\s*"[^"]+",$/.test(out[out.length - 1])) continue
  out.push(l)
}
console.log(out.join("\n"))
