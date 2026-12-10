import { randomBytes } from "node:crypto"
import { execFileSync, spawnSync } from "node:child_process"
import { lookup } from "node:dns/promises"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { assertFreshDatabases, buildIsolatedTestEnv, cleanupOwnedContainer, createOwnedDatabase, createOwnedDatabaseName, validateLocalDockerEndpoint, validateTestDatabaseTarget } from "./test-database.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const backend = path.join(root, "maikede-backend/apps/backend")
const require = createRequire(path.join(backend, "package.json"))
const { Client } = require("pg")
const frameworkSuites = new Set(["module", "http", "review-http"])
const modes = new Set(["probe", "failure-probe", ...frameworkSuites, "generate-refund"])
const argv = process.argv.slice(2)
const suite = argv.length === 0 ? "probe" : argv[0]?.replace(/^--suite=/, "")

function suiteCommand(mode) {
  if (mode === "module") return { required: "src/modules/refund-safety/__tests__/service.integration.spec.ts", args: ["scripts/run-jest-tests.js", "integration:modules", "--runTestsByPath", "src/modules/refund-safety/__tests__/service.integration.spec.ts"] }
  if (mode === "http") return { required: "integration-tests/http/refund-safety.spec.ts", args: ["scripts/run-jest-tests.js", "integration:http", "--runTestsByPath", "integration-tests/http/refund-safety.spec.ts"] }
  if (mode === "review-http") return { required: "integration-tests/http/review-delivery.spec.ts", args: ["scripts/run-jest-tests.js", "integration:http", "--runTestsByPath", "integration-tests/http/review-delivery.spec.ts"] }
  if (mode === "generate-refund") return { required: "src/modules/refund-safety/index.ts", args: ["../../node_modules/@medusajs/cli/cli.js", "db:generate", "refund_safety"] }
  return null
}

async function main() {
  if (argv.length > 1 || (argv.length && !argv[0].startsWith("--suite=")) || !modes.has(suite)) {
    console.error("Usage: node scripts/isolated-postgres.mjs [--suite=probe|failure-probe|module|http|review-http|generate-refund]")
    return 2
  }
  const id = randomBytes(12).toString("hex")
  const name = createOwnedDatabaseName()
  const report = { at: new Date().toISOString(), suite, runId: id, database: name, passed: false, cleanup: false, exitCode: 1 }
  const command = suiteCommand(suite)
  let maintenance
  let target
  let docker
  let container
  let cleanupDatabase
  let cleanupMedia
  try {
    if (process.env.MAIKEDE_TEST_DATABASE_URL && frameworkSuites.has(suite)) throw new Error("Framework suites require an owned disposable Docker instance")
    if (command && !existsSync(path.join(backend, command.required))) throw new Error("Requested refund integration suite is not delivered yet")
    if (process.env.MAIKEDE_TEST_DATABASE_URL) {
      target = validateTestDatabaseTarget(process.env.MAIKEDE_TEST_DATABASE_URL, process.env.MAIKEDE_TEST_DATABASE_OWNED)
    } else {
      const binary = process.env.DOCKER_BIN || "docker"
      let endpoint
      try {
        if (process.env.DOCKER_HOST && process.env.DOCKER_CONTEXT) throw new Error("Ambiguous Docker endpoint")
        endpoint = process.env.DOCKER_HOST || execFileSync(binary, ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15000, windowsHide: true }).trim()
      } catch {
        throw new Error("Unable to determine the local Docker endpoint")
      }
      validateLocalDockerEndpoint(endpoint)
      const dockerEnv = { ...process.env }
      for (const key of Object.keys(dockerEnv)) if (/^DOCKER_(HOST|CONTEXT|TLS_VERIFY|CERT_PATH)$/i.test(key)) delete dockerEnv[key]
      docker = (operation, args, extra = {}) => {
        try {
          return execFileSync(binary, ["--host", endpoint, ...args], { env: { ...dockerEnv, ...extra }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000, maxBuffer: 1024 * 1024, windowsHide: true }).trim()
        } catch (error) {
          throw new Error(`Isolated Docker ${operation} failed (${error.status ?? error.code ?? "unknown"})`)
        }
      }
      docker("cached image check", ["image", "inspect", "postgres:16-alpine", "--format", "{{.Id}}"])
      container = { name: `maikede-refund-${id}`, nonce: id }
      report.container = container.name
      const password = randomBytes(24).toString("hex")
      const createdContainerId = docker("start", ["run", "--detach", "--rm", "--pull=never", "--name", container.name, "--label", "com.maikede.quality=refund-safety", "--label", `com.maikede.quality.run=${id}`, "--publish", "127.0.0.1::5432", "--env", "POSTGRES_USER", "--env", "POSTGRES_PASSWORD", "--env", "POSTGRES_DB", "postgres:16-alpine"], { POSTGRES_USER: "maikede_test", POSTGRES_PASSWORD: password, POSTGRES_DB: "postgres" })
      if (!/^[a-f0-9]{64}$/.test(createdContainerId)) throw new Error("Docker returned an invalid immutable container id")
      container.id = createdContainerId
      report.containerId = container.id
      const published = docker("port inspection", ["port", container.id, "5432/tcp"])
      const port = /^127\.0\.0\.1:([0-9]+)$/.exec(published)?.[1]
      if (!port) throw new Error("Docker did not publish an unambiguous loopback port")
      target = validateTestDatabaseTarget(`postgresql://maikede_test:${password}@127.0.0.1:${port}/postgres`, "1")
    }
    const until = Date.now() + 30000
    while (!maintenance && Date.now() < until) {
      const candidate = new Client({ ...target, ssl: false, connectionTimeoutMillis: 1000 })
      try {
        await candidate.connect()
        await candidate.query("SELECT 1")
        maintenance = candidate
      } catch {
        await candidate.end().catch(() => {})
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
    }
    if (!maintenance) throw new Error("Isolated PostgreSQL did not become ready")
    const version = await maintenance.query("SHOW server_version_num")
    if (Number(version.rows[0]?.server_version_num) < 150000) throw new Error("PostgreSQL 15 or newer is required")
    if (suite === "probe" || suite === "failure-probe") {
      cleanupDatabase = await createOwnedDatabase(maintenance, name)
      const first = new Client({ ...target, database: name, ssl: false })
      const second = new Client({ ...target, database: name, ssl: false })
      try {
        await first.connect()
        await second.connect()
        await first.query("CREATE TABLE isolation_probe (value integer NOT NULL)")
        await first.query("INSERT INTO isolation_probe(value) VALUES ($1)", [19])
        const observed = await second.query("SELECT value FROM isolation_probe")
        if (observed.rows.length !== 1 || observed.rows[0].value !== 19) throw new Error("Isolated database probe did not round-trip")
        report.probeValue = 19
        report.independentConnections = 2
      } finally {
        await first.end().catch(() => {})
        await second.end().catch(() => {})
      }
      report.exitCode = suite === "failure-probe" ? 7 : 0
    } else {
      if (suite === "generate-refund") cleanupDatabase = await createOwnedDatabase(maintenance, name)
      else await assertFreshDatabases(maintenance, name)
      const framework = frameworkSuites.has(suite)
      if (framework) {
        const entries = await lookup("localhost", { all: true })
        if (!entries.some(({ address }) => address === target.host) || entries.some(({ address }) => !["127.0.0.1", "::1"].includes(address))) {
          throw new Error("Medusa test localhost must resolve only to loopback and include the owned endpoint")
        }
      }
      const env = buildIsolatedTestEnv(process.env, target, name, { framework })
      if (suite === "review-http") {
        const parent = realpathSync(tmpdir())
        const prefix = `maikede-review-media-${id}-`
        const directory = mkdtempSync(path.join(parent, prefix))
        const identity = lstatSync(directory)
        cleanupMedia = () => {
          const current = lstatSync(directory)
          if (path.dirname(directory) !== parent || !path.basename(directory).startsWith(prefix) ||
            path.resolve(directory) !== directory || realpathSync(directory) !== directory ||
            !current.isDirectory() || current.isSymbolicLink() || current.dev !== identity.dev || current.ino !== identity.ino) {
            throw new Error("Review media cleanup target is not owned")
          }
          rmSync(directory, { recursive: true })
        }
        mkdirSync(path.join(directory, "public"))
        mkdirSync(path.join(directory, "private"))
        env.MAIKEDE_TEST_MEDIA_ROOT = directory
        env.REVIEW_IMAGE_SECRET = randomBytes(32).toString("hex")
      }
      const child = spawnSync(process.execPath, command.args, { cwd: backend, env, stdio: "inherit", windowsHide: true, timeout: 20 * 60 * 1000 })
      report.exitCode = child.status === 0 && !child.error && !child.signal ? 0 : child.status || 1
      if (child.error) report.error = child.error.code || "CHILD_ERROR"
    }
    report.passed = report.exitCode === 0
  } catch (error) {
    report.error = error instanceof Error ? error.message : "Isolated database run failed"
    console.error(`[isolated-db] ${report.error}`)
  } finally {
    let cleanup = true
    if (maintenance) {
      try {
        if (!container && cleanupDatabase) await cleanupDatabase()
      } catch {
        cleanup = false
      }
      await maintenance.end().catch(() => { cleanup = false })
    }
    if (container && docker) {
      try {
        report.cleanupContainerId = cleanupOwnedContainer(docker, container)
      } catch {
        cleanup = false
      }
    }
    if (cleanupMedia) {
      try {
        cleanupMedia()
        report.mediaCleanup = true
      } catch {
        report.mediaCleanup = false
        cleanup = false
      }
    }
    report.cleanup = cleanup
    if (!cleanup) {
      report.passed = false
      report.exitCode = report.exitCode || 1
      console.error("[isolated-db] Owned-resource cleanup needs attention")
    }
    mkdirSync(path.join(root, ".quality"), { recursive: true })
    writeFileSync(path.join(root, `.quality/refund-db-${id}.json`), JSON.stringify(report, null, 2) + "\n")
    console.log(`[isolated-db] suite=${suite} passed=${report.passed} cleanup=${report.cleanup} exit=${report.exitCode}`)
  }
  return report.exitCode
}

process.exitCode = await main()
