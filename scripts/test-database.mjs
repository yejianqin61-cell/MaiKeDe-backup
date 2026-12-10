import { randomBytes } from "node:crypto"

export function refundDatabaseStages(root) {
  return ["module", "http"].map((suite) => ({
    name: `database:refund-${suite}`,
    cwd: root,
    args: ["scripts/isolated-postgres.mjs", `--suite=${suite}`],
    timeout: 21 * 60 * 1000,
  }))
}

export function validateTestDatabaseTarget(rawUrl, owned) {
  if (owned !== "1") throw new Error("Explicit isolated test database ownership is required")
  if (typeof rawUrl !== "string" || /[?#\u0000-\u0020\u007f]/.test(rawUrl)) {
    throw new Error("Invalid isolated database URL modifiers")
  }
  let url
  try {
    url = new URL(rawUrl)
  } catch {
    throw new Error("Invalid isolated database URL")
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("Only PostgreSQL test URLs are allowed")
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) throw new Error("Only loopback database targets are allowed")
  if (url.pathname !== "/postgres") throw new Error("Only the postgres maintenance database is allowed")
  const port = Number(url.port || 5432)
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !url.username) throw new Error("Invalid isolated database connection fields")
  try {
    return { host: host === "localhost" ? "127.0.0.1" : host, port, user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), database: "postgres" }
  } catch {
    throw new Error("Invalid isolated database credentials encoding")
  }
}

export function validateLocalDockerEndpoint(endpoint) {
  if (typeof endpoint !== "string" || /[?#\u0000-\u0020\u007f]/.test(endpoint)) throw new Error("Invalid local Docker endpoint")
  const localUnix = ["unix:///var/run/docker.sock", "unix:///run/docker.sock"].includes(endpoint) || /^unix:\/\/\/run\/user\/[0-9]+\/docker\.sock$/.test(endpoint)
  const localPipe = /^npipe:\/{4}\.\/pipe\/(docker_engine|dockerDesktopLinuxEngine)$/i.test(endpoint)
  if (!localUnix && !localPipe) throw new Error("Only known local Docker pipe or socket endpoints are allowed")
  return endpoint
}

export function buildIsolatedTestEnv(parent, target, name, { framework = false } = {}) {
  if (!/^maikede_test_refund_[a-f0-9]{24}$/.test(name)) throw new Error("Invalid owned test database name")
  if (!target || !["127.0.0.1", "::1"].includes(target.host) || target.database !== "postgres" ||
    !Number.isInteger(target.port) || target.port < 1 || target.port > 65535 || typeof target.user !== "string" || typeof target.password !== "string") {
    throw new Error("Invalid isolated test database target")
  }
  const env = Object.fromEntries(Object.entries(parent).filter(([key]) => !/^(DB_|PG|DATABASE_|PAYPAL_|REFUND_|QUESTION_MODERATOR_|REVIEW_IMAGE_SECRET$|JWT_|COOKIE_|REDIS_|MEDUSA_|MAIKEDE_TEST_|EXECUTION_CONTEXT$|NODE_ENV$|NODE_OPTIONS$|NODE_USE_ENV_PROXY$|NODE_TLS_REJECT_UNAUTHORIZED$|NODE_EXTRA_CA_CERTS$|HTTPS?_PROXY$|ALL_PROXY$|NO_PROXY$|STORE_CORS$|ADMIN_CORS$|AUTH_CORS$)/i.test(key)))
  const url = new URL("postgresql://127.0.0.1/postgres")
  url.hostname = target.host === "::1" ? "[::1]" : target.host
  url.port = String(target.port)
  url.username = target.user
  url.password = target.password
  url.pathname = `/${name}`
  return {
    ...env,
    NODE_ENV: "test",
    MAIKEDE_TEST_ISOLATED: "1",
    MAIKEDE_TEST_DB_NAME: name,
    DATABASE_URL: url.href,
    DB_HOST: framework ? "localhost" : target.host,
    DB_PORT: String(target.port),
    DB_USERNAME: target.user,
    DB_PASSWORD: target.password,
    PGSSLMODE: "disable",
    PAYPAL_CLIENT_ID: "isolated-fixture",
    PAYPAL_CLIENT_SECRET: "isolated-fixture",
    PAYPAL_ENVIRONMENT: "sandbox",
    PAYPAL_RETURN_URL: "http://127.0.0.1/fixture-return",
    PAYPAL_CANCEL_URL: "http://127.0.0.1/fixture-cancel",
    REFUND_GUARD_SECRET: randomBytes(32).toString("hex"),
    JWT_SECRET: randomBytes(32).toString("hex"),
    COOKIE_SECRET: randomBytes(32).toString("hex"),
    STORE_CORS: "http://127.0.0.1",
    ADMIN_CORS: "http://127.0.0.1",
    AUTH_CORS: "http://127.0.0.1",
    NEXT_TELEMETRY_DISABLED: "1",
  }
}

export function createOwnedDatabaseName() {
  return `maikede_test_refund_${randomBytes(12).toString("hex")}`
}

export async function createOwnedDatabase(client, name) {
  await assertFreshDatabases(client, name)
  await client.query(`CREATE DATABASE "${name}"`)
  let active = true
  return async () => {
    if (!active) return
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
    active = false
  }
}

export function cleanupOwnedContainer(docker, reference) {
  if (!reference || !/^[a-f0-9]{24}$/.test(reference.nonce)) throw new Error("Invalid owned container reference")
  if (reference.id !== undefined && !/^[a-f0-9]{64}$/.test(reference.id)) throw new Error("Invalid immutable owned container id")
  const filters = reference.id
    ? ["--filter", `id=${reference.id}`]
    : ["--filter", "label=com.maikede.quality=refund-safety", "--filter", `label=com.maikede.quality.run=${reference.nonce}`]
  const candidates = docker("cleanup lookup", ["container", "ls", "--all", "--no-trunc", ...filters, "--format", "{{.ID}}"])
    .split(/\s+/).filter(Boolean)
  if (candidates.length === 0) return null
  if (candidates.length !== 1 || !/^[a-f0-9]{64}$/.test(candidates[0]) || (reference.id && candidates[0] !== reference.id)) {
    throw new Error("Ambiguous immutable owned container id")
  }
  const id = candidates[0]
  const nonce = docker("cleanup ownership", ["inspect", "--format", '{{index .Config.Labels "com.maikede.quality.run"}}', id])
  const owner = docker("cleanup owner", ["inspect", "--format", '{{index .Config.Labels "com.maikede.quality"}}', id])
  if (nonce !== reference.nonce || owner !== "refund-safety") throw new Error("Container cleanup target is not owned")
  docker("cleanup", ["container", "rm", "--force", id])
  return id
}

export async function assertFreshDatabases(client, name) {
  if (typeof name !== "string" || !/^maikede_test_refund_[a-f0-9]{24}$/.test(name)) throw new Error("Invalid owned test database name")
  const result = await client.query("SELECT datname FROM pg_database WHERE datname = ANY($1::text[])", [[name, `${name}-template`]])
  if (!Array.isArray(result.rows) || result.rows.length) throw new Error("Refusing to reuse an existing database or template")
}
