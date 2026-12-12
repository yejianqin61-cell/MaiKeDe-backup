import assert from "node:assert/strict"
import test from "node:test"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

test("isolated database configuration rejects remote targets before connecting", async () => {
  const { validateTestDatabaseTarget } = await import("../../scripts/test-database.mjs")
  assert.throws(() => validateTestDatabaseTarget("postgresql://fixture:fixture@db.example.invalid:5432/postgres", "1"), /loopback|local/i)
})

test("database ownership, modifiers and maintenance name are strict", async () => {
  const { validateTestDatabaseTarget } = await import("../../scripts/test-database.mjs")
  for (const suffix of ["?", "#", "?host=example.invalid", "#fragment"]) {
    assert.throws(() => validateTestDatabaseTarget(`postgres://fixture:fixture@127.0.0.1:5432/postgres${suffix}`, "1"))
  }
  for (const owned of [undefined, "true", true, "0"]) {
    assert.throws(() => validateTestDatabaseTarget("postgres://fixture:fixture@localhost/postgres", owned), /ownership/i)
  }
  assert.throws(() => validateTestDatabaseTarget("postgres://fixture:fixture@localhost/medusa_maikede", "1"), /maintenance/i)
  assert.throws(() => validateTestDatabaseTarget("https://fixture:fixture@localhost/postgres", "1"), /PostgreSQL/i)
  assert.deepEqual(validateTestDatabaseTarget("postgres://fixture:f%40ke@localhost:55436/postgres", "1"), {
    host: "127.0.0.1", port: 55436, user: "fixture", password: "f@ke", database: "postgres",
  })
})

test("owned database names are random and pre-existing databases are never reused", async () => {
  const { createOwnedDatabaseName, assertFreshDatabases } = await import("../../scripts/test-database.mjs")
  const names = Array.from({ length: 20 }, () => createOwnedDatabaseName())
  assert.equal(new Set(names).size, 20)
  for (const name of names) assert.match(name, /^maikede_test_refund_[a-f0-9]{24}$/)
  const calls = []
  const name = `maikede_test_refund_${"a".repeat(24)}`
  for (const existing of [name, `${name}-template`]) {
    await assert.rejects(assertFreshDatabases({ query: async (...args) => { calls.push(args); return { rows: [{ datname: existing }] } } }, name), /existing/i)
  }
  assert.ok(calls.every(([sql]) => sql.startsWith("SELECT ") && !/DROP|CREATE|DELETE|UPDATE/.test(sql)))
  assert.deepEqual(calls[0][1], [[name, `${name}-template`]])
  await assert.rejects(assertFreshDatabases({ query: async () => { throw new Error("must not query") } }, "postgres"), /owned/i)
})

test("only known local Docker transports can create test resources", async () => {
  const { validateLocalDockerEndpoint } = await import("../../scripts/test-database.mjs")
  for (const endpoint of ["ssh://root@example.invalid", "tcp://127.0.0.1:2375", "npipe:////remote/pipe/docker_engine", "unix://example.invalid/docker.sock", "unix:///var/run/docker.sock?"]) {
    assert.throws(() => validateLocalDockerEndpoint(endpoint), /local|Docker/i)
  }
  assert.equal(validateLocalDockerEndpoint("npipe:////./pipe/dockerDesktopLinuxEngine"), "npipe:////./pipe/dockerDesktopLinuxEngine")
  assert.equal(validateLocalDockerEndpoint("unix:///var/run/docker.sock"), "unix:///var/run/docker.sock")
})

test("the database CLI refuses unknown modes before contacting Docker", () => {
  const cli = fileURLToPath(new URL("../../scripts/isolated-postgres.mjs", import.meta.url))
  const result = spawnSync(process.execPath, [cli, "--suite=probe;unsafe"], { encoding: "utf8", env: { ...process.env, DOCKER_BIN: "definitely-not-a-docker-command" } })
  assert.equal(result.status, 2)
  assert.match(result.stderr, /Usage:/)
})

test("the database CLI rejects an external instance without ownership before connecting", () => {
  const cli = fileURLToPath(new URL("../../scripts/isolated-postgres.mjs", import.meta.url))
  const result = spawnSync(process.execPath, [cli, "--suite=probe"], { encoding: "utf8", env: { ...process.env, DOCKER_BIN: "definitely-not-a-docker-command", MAIKEDE_TEST_DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:1/postgres", MAIKEDE_TEST_DATABASE_OWNED: "0" } })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /ownership/i)
})

test("test children cannot inherit application payment or database settings", async () => {
  const { buildIsolatedTestEnv, validateTestDatabaseTarget } = await import("../../scripts/test-database.mjs")
  const target = validateTestDatabaseTarget("postgres://fixture:local-fixture@127.0.0.1:55436/postgres", "1")
  const name = `maikede_test_refund_${"b".repeat(24)}`
  const env = buildIsolatedTestEnv({ PATH: "fixture-path", DATABASE_URL: "private-db", PGOPTIONS: "private-options", DB_PASSWORD: "private-db-password", PAYPAL_CLIENT_ID: "private-client", PAYPAL_CLIENT_SECRET: "private-secret", JWT_SECRET: "private-jwt", MEDUSA_CLOUD_API_KEY: "private-cloud", EXECUTION_CONTEXT: "medusa-cloud", MAIKEDE_TEST_MEDIA_ROOT: "private-media-root", REFUND_OPERATOR_READ_IDS: "user_PRIVATE_READ", REFUND_OPERATOR_WRITE_IDS: "user_PRIVATE_WRITE", QUESTION_MODERATOR_READ_IDS: "private-reader", QUESTION_MODERATOR_WRITE_IDS: "private-writer", HTTPS_PROXY: "private-proxy", NODE_USE_ENV_PROXY: "1" }, target, name)
  assert.equal(env.PATH, "fixture-path")
  assert.equal(env.NODE_ENV, "test")
  assert.equal(env.MAIKEDE_TEST_ISOLATED, "1")
  assert.equal(env.MAIKEDE_TEST_DB_NAME, name)
  assert.equal(env.DB_PORT, "55436")
  assert.equal(env.PGOPTIONS, undefined)
  assert.equal(env.NODE_USE_ENV_PROXY, undefined)
  assert.equal(env.MEDUSA_CLOUD_API_KEY, undefined)
  assert.equal(env.EXECUTION_CONTEXT, undefined)
  assert.equal(env.MAIKEDE_TEST_MEDIA_ROOT, undefined)
  assert.equal(env.REFUND_OPERATOR_READ_IDS, undefined)
  assert.equal(env.REFUND_OPERATOR_WRITE_IDS, undefined)
  assert.equal(env.PAYPAL_ENVIRONMENT, "sandbox")
  assert.equal(env.PAYPAL_CLIENT_ID, "isolated-fixture")
  assert.ok(!JSON.stringify(env).includes("private-"))
})

test("framework suites receive a localhost name without changing the pinned numeric database URL", async () => {
  const { buildIsolatedTestEnv, validateTestDatabaseTarget } = await import("../../scripts/test-database.mjs")
  const target = validateTestDatabaseTarget("postgres://fixture:local-fixture@127.0.0.1:55436/postgres", "1")
  const name = `maikede_test_refund_${"b".repeat(24)}`
  const env = buildIsolatedTestEnv({ DB_HOST: "outside.invalid" }, target, name, { framework: true })
  assert.equal(env.DB_HOST, "localhost")
  assert.equal(new URL(env.DATABASE_URL).hostname, "127.0.0.1")
  assert.equal(env.DB_PORT, "55436")
  assert.equal(buildIsolatedTestEnv({}, target, name).DB_HOST, "127.0.0.1")
})

test("a database creation conflict never grants a cleanup capability", async () => {
  const { createOwnedDatabase } = await import("../../scripts/test-database.mjs")
  const calls = []
  const client = { query: async (sql) => {
    calls.push(sql)
    if (sql.startsWith("SELECT ")) return { rows: [] }
    if (sql.startsWith("CREATE ")) throw Object.assign(new Error("fixture collision"), { code: "42P04" })
    throw new Error("must not drop a database")
  } }
  await assert.rejects(createOwnedDatabase(client, `maikede_test_refund_${"d".repeat(24)}`), /collision/)
  assert.equal(calls.filter((sql) => sql.startsWith("DROP ")).length, 0)
})

test("owned database cleanup exists only after creation and is idempotent", async () => {
  const { createOwnedDatabase } = await import("../../scripts/test-database.mjs")
  const calls = []
  const cleanup = await createOwnedDatabase({ query: async (sql) => { calls.push(sql); return { rows: [] } } }, `maikede_test_refund_${"e".repeat(24)}`)
  await cleanup()
  await cleanup()
  assert.equal(calls.filter((sql) => sql.startsWith("CREATE ")).length, 1)
  assert.equal(calls.filter((sql) => sql.startsWith("DROP ")).length, 1)
})

test("container cleanup verifies and removes only the immutable owned id", async () => {
  const { cleanupOwnedContainer } = await import("../../scripts/test-database.mjs")
  const id = "a".repeat(64)
  const nonce = "b".repeat(24)
  const calls = []
  const docker = (operation, args) => {
    calls.push([operation, args])
    if (operation === "cleanup lookup") return id
    if (operation === "cleanup ownership") return nonce
    if (operation === "cleanup owner") return "refund-safety"
    return ""
  }
  assert.equal(cleanupOwnedContainer(docker, { id, nonce, name: "unrelated-container-now-uses-the-old-name" }), id)
  const removals = calls.filter(([operation]) => operation === "cleanup")
  assert.equal(removals.length, 1)
  assert.equal(removals[0][1].at(-1), id)
  assert.ok(calls.every(([, args]) => !args.includes("unrelated-container-now-uses-the-old-name")))
  assert.throws(() => cleanupOwnedContainer((operation) => operation === "cleanup lookup" ? id : "foreign-owner", { id, nonce }), /owned|owner/i)
})

test("isolated application and Jest configuration never load business dotenv", () => {
  const require = createRequire(new URL("../../maikede-backend/package.json", import.meta.url))
  const ts = require("typescript")
  for (const filename of ["jest.config.js", "medusa-config.ts"]) {
    const source = readFileSync(new URL(`../../maikede-backend/apps/backend/${filename}`, import.meta.url), "utf8")
    const code = filename.endsWith(".ts") ? ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText : source
    for (const isolated of [true, false]) {
      let loads = 0
      const env = isolated ? { NODE_ENV: "test", MAIKEDE_TEST_ISOLATED: "1", TEST_TYPE: "unit" } : { NODE_ENV: "development" }
      const utils = { loadEnv() { loads++ }, defineConfig(config) { return config } }
      const fixtureModule = { exports: {} }
      const requireFixture = (name) => name === "node:path" ? require(name) : utils
      new Function("require", "module", "exports", "process", code)(requireFixture, fixtureModule, fixtureModule.exports, { env, cwd: () => "fixture" })
      assert.equal(loads, isolated ? 0 : 1, `${filename}: isolated=${isolated}`)
    }
  }
})

test("isolated Jest setup refuses non-loopback financial fetches", async () => {
  const source = readFileSync(new URL("../../maikede-backend/apps/backend/integration-tests/setup.js", import.meta.url), "utf8")
  const calls = []
  const fakeGlobal = { fetch: async (...args) => { calls.push(args); return "fixture-response" } }
  new Function("require", "globalThis", "process", source)(() => ({ MetadataStorage: { clear() {} } }), fakeGlobal, { env: { NODE_ENV: "test", MAIKEDE_TEST_ISOLATED: "1" } })
  await assert.rejects(fakeGlobal.fetch("https://api-m.sandbox.paypal.com/v1/oauth2/token"), /isolated|loopback/i)
  assert.equal(calls.length, 0)
  assert.equal(await fakeGlobal.fetch("http://127.0.0.1:8001/fixture"), "fixture-response")
  assert.equal(calls.length, 1)
  assert.equal(calls[0][1]?.redirect, "error")
})
