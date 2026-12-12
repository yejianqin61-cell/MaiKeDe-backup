import fs from "node:fs"
const doc = "C:\\Users\\USER\\Desktop\\MaikeDe\\docs\\tasks\\phase-b2\\r6-recheck-2026-12-01.md"
let t = fs.readFileSync(doc, "utf8")
const oldLine = "单独复现同一请求（`.b2x2-scratch/15-create-debug.txt`）："
const newLine = "单独复现同一请求（原始输出：`evidence/b2r6r/06-a-group-exact-error.txt`）："
if (!t.includes(oldLine)) throw new Error("anchor not found")
t = t.replace(oldLine, newLine)
fs.writeFileSync(doc, t, "utf8")
console.log("patched")
