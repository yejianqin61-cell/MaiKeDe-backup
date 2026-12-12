import fs from "node:fs"
const doc = "C:\\Users\\USER\\Desktop\\MaikeDe\\docs\\tasks\\phase-b2\\r6-recheck-2026-12-01.md"
let t = fs.readFileSync(doc, "utf8")
const anchor = "node .b2x2-scratch\\b2x2-api3.mjs http://127.0.0.1:9300 .b2x2-scratch\\24-api3-run.json\n```"
const add = "node .b2x2-scratch\\b2x2-api3.mjs http://127.0.0.1:9300 .b2x2-scratch\\24-api3-run.json\n```\n\n脚本副本：`evidence/b2r6r/scripts/b2x2-api3.mjs`（密码只从环境变量 `B2X2_PASSWORD` 读取，文件里没有凭据）。"
if (!t.includes(anchor)) throw new Error("command block not found")
t = t.replace(anchor, add)
fs.writeFileSync(doc, t, "utf8")
console.log("patched")
