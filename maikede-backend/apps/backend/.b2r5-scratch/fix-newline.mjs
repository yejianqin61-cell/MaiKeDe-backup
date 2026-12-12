import fs from "node:fs"
const p = "../../../docs/tasks/phase-b2/r5-inquiry-backend.md"
let s = fs.readFileSync(p, "utf8")
if (!s.endsWith("\n")) { fs.writeFileSync(p, s + "\n", "utf8"); console.log("added trailing newline") }
else console.log("newline already present")
const back = fs.readFileSync(p)
console.log("bytes", back.length, "endsWithLF", back[back.length - 1] === 10)