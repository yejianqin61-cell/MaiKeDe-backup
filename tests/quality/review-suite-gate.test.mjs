import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import test from "node:test"
import { fileURLToPath } from "node:url"

const root = new URL("../../", import.meta.url)

test("CI runs the documented isolated review command", () => {
  const workflow = readFileSync(new URL(".github/workflows/quality.yml", root), "utf8")
  assert.match(workflow, /run: npm run check:db -- --suite=review-http\s/)
})

test("review HTTP refuses existing instances before connecting even with an ownership flag", () => {
  const result = spawnSync(process.execPath, ["scripts/isolated-postgres.mjs", "--suite=review-http"], {
    cwd: fileURLToPath(root), encoding: "utf8", timeout: 5_000,
    env: { ...process.env, MAIKEDE_TEST_DATABASE_URL: "refused-before-parsing", MAIKEDE_TEST_DATABASE_OWNED: "1" },
  })
  assert.equal(result.error, undefined)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Framework suites require an owned disposable Docker instance/)
})
