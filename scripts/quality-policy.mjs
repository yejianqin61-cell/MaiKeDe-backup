import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { checkBuildTypePolicy, findAddedComments } from "./quality-policy-lib.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const require = createRequire(path.join(root, "maikede-storefront/package.json"))
const ts = require("typescript")
const configPath = "maikede-storefront/next.config.js"
const failures = checkBuildTypePolicy(ts, readFileSync(path.join(root, configPath), "utf8"), configPath)

let base = process.env.QUALITY_BASE_REF || "HEAD"
if (/^0+$/.test(base)) {
  base = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
}
if (base.startsWith("-")) {
  throw new Error("Invalid Git comparison base")
}
const diff = spawnSync("git", ["-c", "core.quotepath=false", "diff", "--no-ext-diff", "--unified=0", base, "--", "*.ts", "*.tsx", "*.js", "*.jsx", "*.mjs", "*.cjs"], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 16 * 1024 * 1024,
  windowsHide: true,
})
if (diff.error || diff.status !== 0) {
  console.error("Cannot validate code policy against the requested Git base")
  process.exit(1)
}
const changed = new Map()
let file
let line = 0
for (const entry of diff.stdout.split("\n")) {
  if (entry.startsWith("+++ b/")) {
    file = entry.slice(6).replace(/\r$/, "")
    changed.set(file, new Set())
  } else if (entry.startsWith("+++ ")) {
    file = undefined
  } else if (entry.startsWith("@@")) {
    line = Number(/\+(\d+)/.exec(entry)?.[1] ?? 0)
  } else if (file && entry.startsWith("+")) {
    changed.get(file).add(line++)
  } else if (file && !entry.startsWith("-") && !entry.startsWith("\\")) {
    line++
  }
}
for (const [filename, lines] of changed) {
  failures.push(...findAddedComments(ts, filename, readFileSync(path.join(root, filename), "utf8"), lines))
}
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log("Code policy passed for the Git diff; stage new files before checking")
