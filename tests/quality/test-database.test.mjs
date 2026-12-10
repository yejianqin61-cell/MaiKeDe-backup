import assert from "node:assert/strict"
import test from "node:test"

test("isolated database configuration rejects remote targets before connecting", async () => {
  const { validateTestDatabaseTarget } = await import("../../scripts/test-database.mjs")
  assert.throws(() => validateTestDatabaseTarget("postgresql://fixture:fixture@db.example.invalid:5432/postgres", "1"), /loopback|local/i)
})
