import { mkdirSync, readdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { runStages } from "../../scripts/quality-runner.mjs"

export function discoverBrowserSuites(browserDir) {
  return readdirSync(browserDir)
    .filter((file) => file === "refund-admin.mjs" || file.endsWith(".browser.mjs"))
    .sort()
}

const currentFile = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === currentFile) {
  const browserDir = path.dirname(currentFile)
  const root = path.resolve(browserDir, "../..")
  const suites = discoverBrowserSuites(browserDir)
  if (!suites.length) {
    console.error("No browser verification suites discovered")
    process.exit(1)
  }
  const stages = suites.map((file) => ({
    name: `browser:${file.replace(/(?:\.browser)?\.mjs$/, "")}`,
    cwd: root,
    args: [`tests/browser/${file}`],
    timeout: 180_000,
  }))
  const report = { at: new Date().toISOString(), node: process.version, ...runStages(stages) }
  mkdirSync(path.join(root, ".quality"), { recursive: true })
  writeFileSync(path.join(root, ".quality/browser.json"), `${JSON.stringify(report, null, 2)}\n`)
  console.table(report.results)
  process.exitCode = report.passed ? 0 : 1
}
