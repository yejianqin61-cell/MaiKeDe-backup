const fs = require("node:fs")
const p = "C:\\Users\\USER\\Desktop\\MaikeDe\\docs\\tasks\\phase-b2\\excel-import-acceptance.md"
let doc = fs.readFileSync(p, "utf8")
const oldText = "另写了一个基于 Node 内置 `zlib` 无关实现的 zip/OpenXML 构造器，直接产出合法 `.xlsx`（`PK\\x03\\x04`、inlineStr 单元格）"
const newText = "另写了一个自建的 zip/OpenXML 构造器（stored 条目、inlineStr 单元格，不引用被测代码），直接产出合法 `.xlsx`（文件头 `50 4b 03 04`）"
if (!doc.includes(oldText)) {
  console.error("pattern not found")
  process.exit(1)
}
doc = doc.replace(oldText, newText)
fs.writeFileSync(p, doc, "utf8")
const tail = doc.slice(doc.lastIndexOf("### 复现命令") - 200)
console.log(JSON.stringify({ bytes: fs.statSync(p).size, patched: true, tail }, null, 2))
