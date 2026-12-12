/**
 * Extracts the R6FIX_PROBE JSON report embedded in a captured stdout log.
 *   node extract-probe-json.mjs <log.txt> <out.json>
 * Used because the probe writes its JSON to stdout; this keeps the committed
 * evidence as valid JSON even for the pre-fix run whose log is already captured.
 */
import fs from "node:fs"

const [, , logPath, outPath] = process.argv
const log = fs.readFileSync(logPath, "utf8")
const marker = "R6FIX_PROBE "
const start = log.indexOf(marker)
if (start === -1) {
  throw new Error("no R6FIX_PROBE marker in " + logPath)
}
let index = log.indexOf("{", start + marker.length)
const begin = index
let depth = 0
for (; index < log.length; index += 1) {
  const char = log[index]
  if (char === "{") depth += 1
  if (char === "}") {
    depth -= 1
    if (depth === 0) {
      index += 1
      break
    }
  }
}
const parsed = JSON.parse(log.slice(begin, index))
const text = JSON.stringify(parsed, null, 2)
fs.writeFileSync(outPath, text)
console.log(`${outPath}: total=${parsed.total} mismatched=${parsed.mismatched}`)
