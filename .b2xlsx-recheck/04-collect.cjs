const fs = require("node:fs")
const path = require("node:path")

const ROOT = "C:\\Users\\USER\\Desktop\\MaikeDe"
const SRC = path.join(ROOT, ".b2xlsx-recheck")
const EV = path.join(ROOT, "docs", "tasks", "phase-b2", "evidence", "b2xc")
const log = []
const L = (s) => log.push(s)

// 1) acceptance record: refresh the interim note, then (re)append the appendix once.
const docPath = path.join(ROOT, "docs", "tasks", "phase-b2", "excel-import-acceptance.md")
let doc = fs.readFileSync(docPath, "utf8")
const marker = "## 复核（提交 `775c759`）：Excel 段签收"
const cut = doc.indexOf(marker)
if (cut >= 0) {
  doc = doc.slice(0, cut)
  L("removed previous appendix")
}
const noteOld = "若本次重跑确认通过，可在本文件末尾补签核。"
const noteNew =
  "复核已于 2026-11-30 19:47 完成（提交 `775c759`），结论见文末“复核（提交 `775c759`）：Excel 段签收”。"
if (doc.includes(noteOld)) {
  doc = doc.replace(noteOld, noteNew)
  L("interim note updated")
}
const appendix = fs.readFileSync(path.join(SRC, "appendix.md"), "utf8").replace(/\r\n/g, "\n")
const merged = doc.replace(/\s*$/, "\n") + appendix
fs.writeFileSync(docPath, merged, "utf8")
L(`acceptance doc bytes=${fs.statSync(docPath).size}`)

// 2) evidence copies
for (const dir of ["fixtures", "tools", "db"]) {
  fs.mkdirSync(path.join(EV, dir), { recursive: true })
}
const copy = (from, to) => {
  fs.copyFileSync(from, to)
  L(`copied ${path.relative(ROOT, to)} (${fs.statSync(to).size} B)`)
}
for (const f of [
  "b2xc-own.xlsx",
  "b2xc-reordered.xlsx",
  "b2xc-multiline.xlsx",
  "b2xc-no-handle.xlsx",
  "b2xc-crlf-lf.csv",
  "b2xc-crlf.csv",
  "b2-attribute-template-a.csv",
  "b2-attribute-template-b.csv",
  "build.json",
]) {
  copy(path.join(SRC, "fixtures", f), path.join(EV, "fixtures", f))
}
for (const f of ["01-build-own-xlsx.cjs", "readback.ts", "03-check-exports.cjs", "02-run-all.ps1", "appendix.md"]) {
  copy(path.join(SRC, f), path.join(EV, "tools", f))
}
for (const f of ["s0-baseline.json", "r1-db.json", "r2-db.json", "r4-db.json", "r5-db.json", "r7a-db.json", "r7b-db.json", "final-db.json"]) {
  copy(path.join(SRC, f), path.join(EV, "db", f))
}
for (const f of [
  "r1-export.csv", "r2-export.csv", "r3-export.csv", "r4-export.csv", "r5-export.csv",
  "r7a-export.csv", "r7b-export.csv", "r8-export.csv",
  "r1-decoded.csv", "r4-decoded.csv", "r8-decoded.csv",
]) {
  const from = path.join(SRC, f)
  if (fs.existsSync(from)) copy(from, path.join(EV, f))
}
copy(path.join(SRC, "02-run-log.txt"), path.join(EV, "01-run-log.txt"))
copy(path.join(SRC, "03-check-log.txt"), path.join(EV, "02-export-check.txt"))

fs.writeFileSync(
  path.join(EV, "03-repro-commands.txt"),
  [
    "Work dir: C:\\Users\\USER\\Desktop\\MaikeDe\\maikede-backend\\apps\\backend",
    "",
    "1) baseline / per-run DB dump (read-only, medusa exec):",
    "   READBACK_OUT=<out.json> [READBACK_HANDLES=h1,h2] npm exec -- medusa exec ./src/scripts/b2x-recheck-dump.ts",
    "   (script: tools/readback.ts)",
    "",
    "2) import runs R1..R8 (PowerShell, from apps/backend):",
    "   powershell -ExecutionPolicy Bypass -File tools/02-run-all.ps1",
    "   scripts and fixtures must be at C:\\Users\\USER\\Desktop\\MaikeDe\\.b2xlsx-recheck",
    "",
    "3) independent export assertions (no json-2-csv):",
    "   node tools/03-check-exports.cjs",
    "",
    "4) CRLF defect minimal repro:",
    "   $env:B2_CSV_FILE = '<repo>\\docs\\tasks\\phase-b2\\evidence\\b2xc\\fixtures\\b2xc-crlf.csv'",
    "   $env:B2_CSV_EXPORT = '<tmp>\\crlf-export.csv'",
    "   npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts",
    "   expected currency_code usd, actual usd\\r (hex 7573640d) with exit code 0",
  ].join("\r\n"),
  "utf8"
)
L("03-repro-commands.txt written")
fs.writeFileSync(path.join(SRC, "04-collect-log.txt"), log.join("\r\n") + "\r\nDONE\r\n", "utf8")
console.log(log.join("\n"))
