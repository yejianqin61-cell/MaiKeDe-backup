import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { runStages } from "../../scripts/quality-runner.mjs"
import { refundDatabaseStages } from "../../scripts/test-database.mjs"

const root = new URL("../../", import.meta.url)

test("the refund command and CI share both isolated suites", () => {
  const { scripts } = JSON.parse(readFileSync(new URL("package.json", root), "utf8"))
  const workflow = readFileSync(new URL(".github/workflows/quality.yml", root), "utf8")
  assert.equal(scripts["check:refunds"], "node scripts/quality.mjs --refund-db")
  assert.match(workflow, /run: npm run check:refunds\b/)
  assert.deepEqual(refundDatabaseStages("fixture-root").map(({ args }) => args), [
    ["scripts/isolated-postgres.mjs", "--suite=module"],
    ["scripts/isolated-postgres.mjs", "--suite=http"],
  ])
})

test("a failed database suite fails the refund gate without skipping the other suite", () => {
  const seen = []
  const report = runStages(refundDatabaseStages("fixture-root"), {
    execute: (_executable, [, suite]) => {
      seen.push(suite)
      return { status: suite.endsWith("module") ? 7 : 0 }
    },
  })
  assert.equal(report.passed, false)
  assert.deepEqual(seen, ["--suite=module", "--suite=http"])
  assert.deepEqual(report.results.map(({ status }) => status), ["failed", "passed"])
})
