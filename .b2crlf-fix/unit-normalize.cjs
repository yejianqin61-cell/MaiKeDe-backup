const fs = require("node:fs")

const src = fs.readFileSync("C:/Users/USER/Desktop/MaikeDe/maikede-backend/apps/backend/src/scripts/b2-csv-import-export.ts", "utf8")
const start = src.indexOf("const normalizeCsvLineEndings = (text: string): string => {")
const end = src.indexOf("\ntype SourceText", start)
if (start < 0 || end < 0) throw new Error("helper not found")
const body = src
  .slice(start, end)
  .replace("const normalizeCsvLineEndings = (text: string): string =>", "const fnImpl = (text) =>")
  .replace(/: string/g, "")
  .replace(/: number/g, "")
const normalize = new Function(body + "\nreturn fnImpl")()

const cases = [
  { name: "crlf", input: "a,b\r\nc,d\r\n", want: "a,b\nc,d\n" },
  { name: "lone-cr", input: "a,b\rc,d\r", want: "a,b\nc,d\n" },
  { name: "already-lf", input: "a,b\nc,d\n", want: "a,b\nc,d\n" },
  { name: "quoted-multiline", input: 'h1,h2\r\n"line1\r\nline2",x\r\n', want: 'h1,h2\n"line1\r\nline2",x\n' },
  { name: "quoted-lone-cr", input: 'h\r\n"a\rb",c\r\n', want: 'h\n"a\rb",c\n' },
  { name: "escaped-quote", input: '"a""b\r\nc",d\r\n', want: '"a""b\r\nc",d\n' },
  { name: "trailing-cell-crlf", input: "x,27\r\n", want: "x,27\n" },
]
let failures = 0
const results = []
for (const c of cases) {
  const got = normalize(c.input)
  const ok = got === c.want
  if (!ok) failures++
  results.push({
    name: c.name,
    ok,
    got_hex: Buffer.from(got).toString("hex"),
    want_hex: Buffer.from(c.want).toString("hex"),
  })
}
console.log(JSON.stringify({ cases: results.length, failures, results }, null, 2))
process.exit(failures ? 1 : 0)
