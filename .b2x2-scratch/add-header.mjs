import fs from "node:fs"
const scratch = "C:\\Users\\USER\\Desktop\\MaikeDe\\.b2x2-scratch"
const src = fs.readFileSync(`${scratch}\\b2x2-api2.mjs`, "utf8")
const notes =
  "/**\n" +
  " * b2x2-api2.mjs — the run that produced evidence/b2r6r/scripts/b2x2-api2-run.txt (12 failed).\n" +
  " * Kept for reproduction only. Two known test-harness bugs caused every failure:\n" +
  " *   1. cleanup used ?handle=b2x2 (exact match) so old b2x2- products survived -> A1 400 already exists;\n" +
  " *   2. the import CSV wrote Product Metadata as \"\"\"\" instead of valid JSON -> 400 invalid JSON.\n" +
  " * The fixed harness is C:\\Users\\USER\\Desktop\\MaikeDe\\.b2x2-scratch\\b2x2-api3.mjs (not committed).\n" +
  " * The Admin password is read from env B2X2_PASSWORD; no secret lives in this file.\n" +
  " */\n"
fs.writeFileSync(`${scratch}\\b2x2-api2-header.mjs`, notes + src, "utf8")
console.log(`header-chars=${notes.length} source-chars=${src.length}`)
