const fs = require("node:fs")
const p = "C:\\Users\\USER\\Desktop\\MaikeDe\\docs\\tasks\\phase-b2\\excel-import-acceptance.md"
let doc = fs.readFileSync(p, "utf8")
let changed = []

const pairs = [
  ["| `fixtures/b2xc-own.xlsx` |", "| `evidence/b2xc/fixtures/b2xc-own.xlsx` |"],
  ["| `fixtures/b2xc-reordered.xlsx` |", "| `evidence/b2xc/fixtures/b2xc-reordered.xlsx` |"],
  ["| `fixtures/b2xc-multiline.xlsx` |", "| `evidence/b2xc/fixtures/b2xc-multiline.xlsx` |"],
  ["| `fixtures/b2xc-no-handle.xlsx` |", "| `evidence/b2xc/fixtures/b2xc-no-handle.xlsx` |"],
  ["| `fixtures/b2xc-crlf.csv` |", "| `evidence/b2xc/fixtures/b2xc-crlf.csv` |"],
]
for (const [from, to] of pairs) {
  if (doc.includes(from)) { doc = doc.replace(from, to); changed.push(from) }
}

const anchor = "- 本次复核新增 7 个虚构商品"
const bullet =
  "- 未跟踪临时目录按 PM 要求保留，未入库：`.b2xlsx-recheck/`（样例原件、R1–R8 日志、数据库快照、脚本）；仓库内提交的是文档与 `evidence/b2xc/` 下的副本。\n"
if (doc.includes(anchor) && !doc.includes(".b2xlsx-recheck/`（样例原件")) {
  const idx = doc.indexOf(anchor)
  doc = doc.slice(0, idx) + bullet + doc.slice(idx)
  changed.push("temp dir bullet")
}

fs.writeFileSync(p, doc, "utf8")
console.log(JSON.stringify({ bytes: fs.statSync(p).size, changed }, null, 2))
