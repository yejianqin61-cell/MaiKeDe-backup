import assert from "node:assert/strict"
import test from "node:test"
import {
  assertFreshDatabases,
  cleanupOwnedContainer,
  createOwnedDatabaseName,
  validateTestDatabaseTarget,
} from "../../scripts/test-database.mjs"

const testTarget = "postgresql://fixture-user@127.0.0.1:5432/postgres"

test("isolated PostgreSQL rejects parameters including an empty query or fragment", () => {
  for (const suffix of [
    "?",
    "#",
    "?sslmode=require",
    "?host=example.invalid",
    "#not-a-database",
  ]) {
    assert.throws(() => validateTestDatabaseTarget(testTarget + suffix, "1"), suffix)
  }
  assert.doesNotThrow(() => validateTestDatabaseTarget(testTarget, "1"))
})

test("a connection string cannot substitute a remote endpoint, app database or ownership flag", () => {
  for (const target of [
    "postgresql://127.0.0.1@example.invalid:5432/postgres",
    "postgresql://fixture-user@localhost.example.invalid:5432/postgres",
    "postgresql://fixture-user@127.0.0.1:5432/maikede_business",
    "mysql://fixture-user@127.0.0.1:5432/postgres",
  ]) {
    assert.throws(() => validateTestDatabaseTarget(target, "1"), target)
  }
  for (const ownership of [undefined, "0", "true", "1 ", 1]) {
    assert.throws(() => validateTestDatabaseTarget(testTarget, ownership))
  }
})

test("the isolated database name is fresh and uses the owned namespace", () => {
  const names = new Set()
  for (let index = 0; index < 12; index++) {
    const name = createOwnedDatabaseName()
    assert.match(name, /^maikede_test_refund_[a-f0-9]{24}$/)
    names.add(name)
  }
  assert.equal(names.size, 12)
})

test("a pre-existing target or template stops setup without issuing a mutating query", async () => {
  const name = createOwnedDatabaseName()
  for (const existingName of [name, `${name}-template`]) {
    const queries = []
    const client = {
      async query(input, values) {
        const sql = typeof input === "string" ? input : input.text
        queries.push(sql)
        const parameters = typeof input === "string" ? values : input.values
        const matches = parameters?.flat(Infinity).includes(existingName)
        return { rowCount: matches ? 1 : 0, rows: matches ? [{ datname: existingName }] : [] }
      },
    }
    await assert.rejects(assertFreshDatabases(client, name))
    assert.ok(queries.length > 0)
    for (const query of queries) assert.match(query, /^\s*SELECT\b/i)
  }
})

test("a known container ID never authorizes removal of a different matching-looking ID", () => {
  const id = "a".repeat(64)
  const unrelated = "b".repeat(64)
  const nonce = "c".repeat(24)
  const actions = []
  const docker = (action, args) => {
    actions.push(action)
    assert.ok(args.includes(`id=${id}`))
    return unrelated
  }
  assert.throws(() => cleanupOwnedContainer(docker, { id, nonce }), /immutable/i)
  assert.deepEqual(actions, ["cleanup lookup"])
})

test("nonce fallback refuses ambiguous candidates and never removes either container", () => {
  const ids = ["a".repeat(64), "b".repeat(64)]
  const nonce = "c".repeat(24)
  const actions = []
  const docker = (action, args) => {
    actions.push(action)
    assert.ok(args.includes("label=com.maikede.quality=refund-safety"))
    assert.ok(args.includes(`label=com.maikede.quality.run=${nonce}`))
    return ids.join("\n")
  }
  assert.throws(() => cleanupOwnedContainer(docker, { nonce }), /ambiguous/i)
  assert.deepEqual(actions, ["cleanup lookup"])
})
