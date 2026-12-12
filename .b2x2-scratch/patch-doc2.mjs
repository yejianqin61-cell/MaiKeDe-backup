import fs from "node:fs"
const doc = "C:\\Users\\USER\\Desktop\\MaikeDe\\docs\\tasks\\phase-b2\\r6-recheck-2026-12-01.md"
let t = fs.readFileSync(doc, "utf8")
const oldLine = "- 服务：验收用的 9300 dev server 已停；8001 storefront、8000 Bug Rojak 本轮未启动也未触碰；9100 管理员服务保持原状（不是我启动的，未停）。"
const newLine = "- 服务：验收用的 9300 dev server 已停（停机与端口复查见 `evidence/b2r6r/05-stop-9300.txt`）；8001 storefront、8000 Bug Rojak 本轮未启动也未触碰；9100 管理员服务保持原状（不是我启动的，未停）。"
if (!t.includes(oldLine)) throw new Error("port line not found")
t = t.replace(oldLine, newLine)
fs.writeFileSync(doc, t, "utf8")
console.log("patched")
