import fs from "node:fs"
const doc = "C:\\Users\\USER\\Desktop\\MaikeDe\\docs\\tasks\\phase-b2\\certification-publish-gate.md"
const t = fs.readFileSync(doc, "utf8")
const lines = t.split(/\r?\n/)
const out = []
out.push(`bom=${t.charCodeAt(0) === 0xfeff}`)
lines.slice(0, 5).forEach((l, i) => out.push(`${i + 1}: ${l}`))
lines.forEach((l, i) => { if (l.includes("b2r6r")) out.push(`${i + 1}: ${l}`) })
fs.writeFileSync("C:\\Users\\USER\\Desktop\\MaikeDe\\.b2x2-scratch\\verify-doc.txt", out.join("\n"), "utf8")
console.log("ok")
