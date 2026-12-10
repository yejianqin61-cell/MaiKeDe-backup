import { randomBytes } from "node:crypto"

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

export function createOwnedDatabaseName() {
  return `maikede_test_refund_${randomBytes(12).toString("hex")}`
}

export async function assertFreshDatabases(client, name) {
  if (typeof name !== "string" || !/^maikede_test_refund_[a-f0-9]{24}$/.test(name)) throw new Error("Invalid owned test database name")
  const result = await client.query("SELECT datname FROM pg_database WHERE datname = ANY($1::text[])", [[name, `${name}-template`]])
  if (!Array.isArray(result.rows) || result.rows.length) throw new Error("Refusing to reuse an existing database or template")
}
