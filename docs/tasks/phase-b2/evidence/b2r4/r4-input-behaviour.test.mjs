// R-4 input-boundary behaviour test: runs the REAL validate* functions
// against the acceptance cases (not a copy, not a mock).
//   A7 disguised image, A7 remote URL, A8 oversized image, A5 author fields,
//   rating range, question length + asker_id.
// Run from anywhere; paths resolve from this file.
import { createRequire } from "node:module"
import { readFileSync, existsSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const backend = resolve(here, "../../../../../maikede-backend/apps/backend")
if (!existsSync(resolve(backend, "src/lib/review-input.ts"))) {
  console.log(`FAIL backend sources not found at ${backend}`)
  process.exit(3)
}
const requireFrom = createRequire(resolve(backend, "package.json"))
const ts = requireFrom("typescript")

const lines = []
const check = (label, ok, detail = "") => lines.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? " -> " + detail : ""}`)

const src = readFileSync(resolve(backend, "src/lib/review-input.ts"), "utf8")
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const mod = { exports: {} }
new Function("module", "exports", "require", "Buffer", js)(mod, mod.exports, requireFrom, Buffer)
const { validateReviewBody, validateQuestionBody } = mod.exports

const ok = { product_id: "prod_1", rating: 4, title: "好", content: "不错" }
check("baseline valid review accepted", "value" in validateReviewBody(ok))
for (const key of ["customer_id", "order_id", "status", "asker_id"]) {
  check(`A5 review body with ${key} refused`, "issues" in validateReviewBody({ ...ok, [key]: "x" }))
}
check("rating 0 refused", "issues" in validateReviewBody({ ...ok, rating: 0 }))
check("rating 6 refused", "issues" in validateReviewBody({ ...ok, rating: 6 }))
check("rating 2.5 refused", "issues" in validateReviewBody({ ...ok, rating: 2.5 }))
check("A7 disguised text-as-png refused", "issues" in validateReviewBody({ ...ok, images: ["data:image/png;base64,bm90YXBuZw=="] }))
check("A7 remote URL refused", "issues" in validateReviewBody({ ...ok, images: ["https://example.com/a.png"] }))
check("A7 data:text refused", "issues" in validateReviewBody({ ...ok, images: ["data:text/plain;base64,aGk="] }))
check("A7 javascript: refused", "issues" in validateReviewBody({ ...ok, images: ["javascript:alert(1)"] }))
const huge = "data:image/png;base64," + Buffer.alloc(6 * 1024 * 1024, 0).toString("base64")
check("A8 6MiB image refused", "issues" in validateReviewBody({ ...ok, images: [huge] }))
const png1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
check("A6 real 1px PNG accepted", "value" in validateReviewBody({ ...ok, images: [png1] }))
check("4 images refused (max 3)", "issues" in validateReviewBody({ ...ok, images: [png1, png1, png1, png1] }))
check("question body with asker_id refused", "issues" in validateQuestionBody({ product_id: "prod_1", question: "这个尺码偏大吗？", asker_id: "cus_x" }))
check("too-short question refused", "issues" in validateQuestionBody({ product_id: "prod_1", question: "hi" }))
check("valid question accepted", "value" in validateQuestionBody({ product_id: "prod_1", question: "这个尺码偏大吗？" }))

const failed = lines.filter((l) => l.startsWith("FAIL")).length
lines.push(`RESULT pass=${lines.filter((l) => l.startsWith("PASS")).length} fail=${failed}`)
console.log(lines.join("\n"))
process.exit(failed ? 1 : 0)
