import fs from "node:fs"

const doc = "C:\\Users\\USER\\Desktop\\MaikeDe\\docs\\tasks\\phase-b2\\certification-publish-gate.md"
let t = fs.readFileSync(doc, "utf8")
let changed = 0

const a1 = "[r6-mixed-alternatives-fix.md](r6-mixed-alternatives-fix.md)"
const i1 = t.indexOf(a1)
if (i1 < 0) throw new Error("update anchor not found")
const insertAt = i1 + a1.length + 1 // after the following 。
const note = "测试侧 2026-12-01 01:05 的独立复验 28/28 通过，见 [r6-recheck-2026-12-01.md](r6-recheck-2026-12-01.md)。"
if (!t.slice(i1, insertAt + 40).includes("r6-recheck-2026-12-01")) {
  t = t.slice(0, insertAt) + note + t.slice(insertAt)
  changed++
}

const a2 = "（`evidence/b2r6fix/02-admin-api-run.json` D1–D5）"
const i2 = t.indexOf(a2)
if (i2 < 0) throw new Error("import row anchor not found")
const replacement = "（`evidence/b2r6fix/02-admin-api-run.json` D1–D5）；测试侧独立复验 28/28，含导入 CSV 的 metadata 必须是合法 JSON（`evidence/b2r6r/`）"
if (!t.includes("evidence/b2r6r/")) {
  t = t.replace(a2, replacement)
  changed++
}

fs.writeFileSync(doc, t, "utf8")
console.log(`changed=${changed}`)
const lines = t.split(/\r?\n/)
lines.forEach((line, idx) => {
  if (line.includes("r6-recheck-2026-12-01")) console.log(`${idx + 1}: ${line.trim()}`)
})
