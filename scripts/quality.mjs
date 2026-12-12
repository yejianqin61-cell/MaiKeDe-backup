import { mkdirSync, readdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { runStages } from "./quality-runner.mjs"
import { refundDatabaseStages } from "./test-database.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const args = process.argv.slice(2)
if (args.length > 1 || args.some((arg) => arg !== "--build" && arg !== "--refund-db")) {
  console.error("Usage: node scripts/quality.mjs [--build|--refund-db]")
  process.exit(2)
}
const backend = path.join(root, "maikede-backend/apps/backend")
const storefront = path.join(root, "maikede-storefront")
const tests = readdirSync(path.join(root, "tests/quality"))
  .filter((file) => file.endsWith(".test.mjs"))
  .sort()
  .map((file) => `tests/quality/${file}`)
if (!tests.length) {
  throw new Error("Quality regression tests must not be empty")
}
const stages = [
  { name: "policy", cwd: root, args: ["scripts/quality-policy.mjs"] },
  { name: "type:backend", cwd: backend, args: ["../../node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false"] },
  { name: "type:storefront", cwd: storefront, args: ["node_modules/typescript/bin/tsc", "--noEmit", "--incremental", "false", "--pretty", "false"] },
  { name: "unit:backend", cwd: backend, args: ["scripts/run-jest-tests.js", "unit"] },
  { name: "regression", cwd: root, args: ["--test", ...tests] },
]
if (args.includes("--build")) {
  stages.push(
    { name: "build:backend", cwd: backend, args: ["../../node_modules/@medusajs/cli/cli.js", "build"], timeout: 600000 },
    {
      name: "build:storefront",
      cwd: storefront,
      args: ["node_modules/next/dist/bin/next", "build"],
      timeout: 600000,
      env: process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
        ? undefined
        : { NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "pk_build_verification_placeholder" },
    }
  )
}
const databaseOnly = args.includes("--refund-db")
const report = { at: new Date().toISOString(), node: process.version, ...runStages(databaseOnly ? refundDatabaseStages(root) : stages) }
mkdirSync(path.join(root, ".quality"), { recursive: true })
writeFileSync(path.join(root, databaseOnly ? ".quality/refunds.json" : ".quality/latest.json"), JSON.stringify(report, null, 2) + "\n")
console.table(report.results)
process.exitCode = report.passed ? 0 : 1
