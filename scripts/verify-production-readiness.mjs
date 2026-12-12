import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const WEAK_SECRET_SUBSTRINGS = [
  "supersecret",
  "changeme",
  "password",
  "placeholder",
  "example",
  "default_secret",
  "12345678",
  "medusa_secret",
]

const REQUIRED_OPERATOR_ENV_KEYS = [
  "REFUND_OPERATOR_READ_IDS",
  "REFUND_OPERATOR_WRITE_IDS",
  "QUESTION_MODERATOR_READ_IDS",
  "QUESTION_MODERATOR_WRITE_IDS",
  "SITE_OPS_OPERATOR_READ_IDS",
  "SITE_OPS_OPERATOR_WRITE_IDS",
  "MERCHANT_OPERATOR_READ_IDS",
  "MERCHANT_OPERATOR_WRITE_IDS",
  "PLATFORM_ADMIN_READ_IDS",
  "PLATFORM_ADMIN_WRITE_IDS",
  "MEMBER_OPERATOR_READ_IDS",
  "MEMBER_OPERATOR_WRITE_IDS",
  "MEMBER_OPERATOR_EXPORT_IDS",
]

const SAFE_OPERATOR_ID_PATTERN = /^[A-Za-z0-9_:@.-]{1,128}$/
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f-\u009f]/

function isLoopbackHost(hostname) {
  const lower = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "")
  return (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower === "127.0.0.1" ||
    lower.startsWith("127.") ||
    lower === "::1" ||
    lower === "0.0.0.0"
  )
}

export function validateHighEntropySecret(name, rawValue) {
  if (typeof rawValue !== "string" || rawValue.length === 0) {
    return `${name} must be configured`
  }
  if (rawValue.trim() !== rawValue || CONTROL_CHAR_PATTERN.test(rawValue)) {
    return `${name} must not contain surrounding whitespace or control characters`
  }
  if (Buffer.byteLength(rawValue, "utf8") < 32) {
    return `${name} must be at least 32 bytes in production`
  }
  const lower = rawValue.toLowerCase()
  for (const token of WEAK_SECRET_SUBSTRINGS) {
    if (lower.includes(token)) {
      return `${name} contains a known placeholder or weak secret token`
    }
  }
  const distinctChars = new Set([...rawValue]).size
  if (distinctChars < 10) {
    return `${name} has insufficient character entropy (${distinctChars} distinct characters)`
  }
  return null
}

function validateHttpsPublicUrl(name, rawValue, { allowPath = false } = {}) {
  if (typeof rawValue !== "string" || !rawValue.trim()) {
    return `${name} must be configured`
  }
  const trimmed = rawValue.trim()
  if (CONTROL_CHAR_PATTERN.test(trimmed) || /\s/.test(trimmed)) {
    return `${name} contains whitespace or control characters`
  }
  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    return `${name} is not a valid URL`
  }
  if (parsed.protocol !== "https:") {
    return `${name} must use https:// in production`
  }
  if (!parsed.hostname || isLoopbackHost(parsed.hostname)) {
    return `${name} must not target a loopback host in production`
  }
  if (parsed.username || parsed.password || parsed.hash) {
    return `${name} must not embed credentials or URL fragments`
  }
  if (!allowPath && ((parsed.pathname && parsed.pathname !== "/") || parsed.search)) {
    return `${name} must be a bare https:// origin without path or query`
  }
  return null
}

function validateCorsOriginList(name, rawValue) {
  if (typeof rawValue !== "string" || !rawValue.trim()) {
    return `${name} must list at least one explicit https:// origin`
  }
  const parts = rawValue.split(",").map((s) => s.trim()).filter(Boolean)
  if (parts.length === 0) {
    return `${name} must list at least one explicit https:// origin`
  }
  for (const origin of parts) {
    if (origin === "*" || origin.includes("*")) {
      return `${name} must not contain wildcard (*) origins`
    }
    if (origin.includes("docs.medusajs.com")) {
      return `${name} must not retain starter docs.medusajs.com origin in production`
    }
    const err = validateHttpsPublicUrl(name, origin, { allowPath: false })
    if (err) return err
  }
  return null
}

function parseOperatorIds(name, rawValue) {
  if (typeof rawValue !== "string" || !rawValue.trim()) {
    return { ok: false, error: `${name} must list at least one explicit operator user ID`, ids: [] }
  }
  const ids = []
  for (const part of rawValue.split(",")) {
    const trimmed = part.trim()
    if (!trimmed) continue
    if (!SAFE_OPERATOR_ID_PATTERN.test(trimmed)) {
      return { ok: false, error: `${name} contains invalid operator identifier`, ids: [] }
    }
    ids.push(trimmed)
  }
  if (ids.length === 0) {
    return { ok: false, error: `${name} must list at least one explicit operator user ID`, ids: [] }
  }
  return { ok: true, ids }
}

export function validateProductionReadiness({
  backendEnv = {},
  storefrontEnv = {},
  mode = "go-live",
} = {}) {
  if (mode !== "go-live" && mode !== "pre-handover") {
    throw new Error("mode must be go-live or pre-handover")
  }

  const blockers = []
  const warnings = []
  const pending_client_credentials = []

  if (backendEnv.NODE_ENV !== "production") {
    blockers.push("Backend NODE_ENV must be 'production'")
  }

  const secretEntries = [
    ["JWT_SECRET", backendEnv.JWT_SECRET],
    ["COOKIE_SECRET", backendEnv.COOKIE_SECRET],
    ["REFUND_GUARD_SECRET", backendEnv.REFUND_GUARD_SECRET],
    ["REVIEW_IMAGE_SECRET", backendEnv.REVIEW_IMAGE_SECRET],
    ["REVALIDATE_SECRET", storefrontEnv.REVALIDATE_SECRET],
  ]

  const validSecretsByValue = new Map()
  for (const [name, value] of secretEntries) {
    const err = validateHighEntropySecret(name, value)
    if (err) {
      blockers.push(err)
    } else {
      const prior = validSecretsByValue.get(value)
      if (prior) {
        blockers.push(`${name} must not reuse the same secret value as ${prior}`)
      } else {
        validSecretsByValue.set(value, name)
      }
    }
  }

  if (backendEnv.MAIKEDE_ENABLE_REDIS !== "true") {
    blockers.push(
      "MAIKEDE_ENABLE_REDIS must be 'true' in production so distributed Redis cache, event-bus, locking and workflow-engine replace single-node fake Redis"
    )
  }

  const rawRedis = typeof backendEnv.REDIS_URL === "string" ? backendEnv.REDIS_URL.trim() : ""
  if (!rawRedis) {
    blockers.push("REDIS_URL must be configured in production")
  } else {
    let parsedRedis = null
    try {
      parsedRedis = new URL(rawRedis)
    } catch {
      blockers.push("REDIS_URL is not a valid URL")
    }
    if (parsedRedis) {
      if (parsedRedis.protocol !== "redis:" && parsedRedis.protocol !== "rediss:") {
        blockers.push("REDIS_URL must use redis:// or rediss:// protocol")
      }
      if (!parsedRedis.hostname || isLoopbackHost(parsedRedis.hostname)) {
        blockers.push("REDIS_URL must not point to a loopback host in production")
      }
      if (
        parsedRedis.protocol === "redis:" &&
        backendEnv.MAIKEDE_ALLOW_VPC_PLAIN_REDIS !== "true"
      ) {
        blockers.push(
          "REDIS_URL must use TLS (rediss://) unless MAIKEDE_ALLOW_VPC_PLAIN_REDIS=true is explicitly approved for an isolated VPC subnet"
        )
      } else if (parsedRedis.protocol === "redis:") {
        warnings.push("REDIS_URL uses unencrypted redis:// under MAIKEDE_ALLOW_VPC_PLAIN_REDIS=true")
      }
    }
  }

  const rawDb = typeof backendEnv.DATABASE_URL === "string" ? backendEnv.DATABASE_URL.trim() : ""
  if (!rawDb) {
    blockers.push("DATABASE_URL must be configured in production")
  } else {
    let parsedDb = null
    try {
      parsedDb = new URL(rawDb)
    } catch {
      blockers.push("DATABASE_URL is not a valid URL")
    }
    if (parsedDb) {
      if (parsedDb.protocol !== "postgres:" && parsedDb.protocol !== "postgresql:") {
        blockers.push("DATABASE_URL must use postgres:// or postgresql://")
      }
      if (!parsedDb.hostname || isLoopbackHost(parsedDb.hostname)) {
        blockers.push("DATABASE_URL must not point to a loopback host in production")
      }
      if (!parsedDb.username || !parsedDb.password || parsedDb.password.length < 16) {
        blockers.push("DATABASE_URL must include an authenticated user and password >= 16 characters")
      }
      const sslMode = parsedDb.searchParams.get("sslmode") || ""
      if (
        !["require", "verify-ca", "verify-full"].includes(sslMode) &&
        backendEnv.MAIKEDE_ALLOW_VPC_PLAIN_PG !== "true"
      ) {
        blockers.push(
          "DATABASE_URL must enforce sslmode=require|verify-ca|verify-full unless MAIKEDE_ALLOW_VPC_PLAIN_PG=true"
        )
      }
    }
  }

  for (const corsKey of ["STORE_CORS", "ADMIN_CORS", "AUTH_CORS"]) {
    const err = validateCorsOriginList(corsKey, backendEnv[corsKey])
    if (err) blockers.push(err)
  }

  for (const [key, val] of [
    ["MEDUSA_BACKEND_URL", storefrontEnv.MEDUSA_BACKEND_URL],
    ["NEXT_PUBLIC_MEDUSA_BACKEND_URL", storefrontEnv.NEXT_PUBLIC_MEDUSA_BACKEND_URL],
    ["NEXT_PUBLIC_BASE_URL", storefrontEnv.NEXT_PUBLIC_BASE_URL],
  ]) {
    const err = validateHttpsPublicUrl(key, val, { allowPath: false })
    if (err) blockers.push(err)
  }

  const operatorMap = new Map()
  for (const key of REQUIRED_OPERATOR_ENV_KEYS) {
    const parsed = parseOperatorIds(key, backendEnv[key])
    if (!parsed.ok) {
      blockers.push(parsed.error)
    } else {
      operatorMap.set(key, new Set(parsed.ids))
    }
  }

  const merchWriters = operatorMap.get("MERCHANT_OPERATOR_WRITE_IDS") ?? new Set()
  const platWriters = operatorMap.get("PLATFORM_ADMIN_WRITE_IDS") ?? new Set()
  const overlappingWriters = [...merchWriters].filter((id) => platWriters.has(id))
  if (
    overlappingWriters.length > 0 &&
    backendEnv.MAIKEDE_ALLOW_DUAL_ROLE_SUPERUSER !== "true"
  ) {
    blockers.push(
      `Duty-separation violation: operator IDs [${overlappingWriters.join(", ")}] hold both MERCHANT_OPERATOR_WRITE_IDS and PLATFORM_ADMIN_WRITE_IDS`
    )
  }

  const recordClientCredentialIssue = (issue) => {
    pending_client_credentials.push(issue)
    if (mode === "go-live") {
      blockers.push(issue)
    }
  }

  if (
    typeof backendEnv.PAYPAL_CLIENT_ID !== "string" ||
    backendEnv.PAYPAL_CLIENT_ID.trim().length < 16
  ) {
    recordClientCredentialIssue("Client credential required: PAYPAL_CLIENT_ID")
  }
  const paypalSecretErr = validateHighEntropySecret(
    "PAYPAL_CLIENT_SECRET",
    backendEnv.PAYPAL_CLIENT_SECRET
  )
  if (paypalSecretErr) {
    recordClientCredentialIssue(`Client credential required: ${paypalSecretErr}`)
  }
  if (backendEnv.PAYPAL_ENVIRONMENT !== "live") {
    recordClientCredentialIssue("Client cutover required: PAYPAL_ENVIRONMENT must be 'live'")
  }
  const retErr = validateHttpsPublicUrl("PAYPAL_RETURN_URL", backendEnv.PAYPAL_RETURN_URL, {
    allowPath: true,
  })
  if (retErr) {
    recordClientCredentialIssue(`Client domain required: ${retErr}`)
  }
  const cancelErr = validateHttpsPublicUrl("PAYPAL_CANCEL_URL", backendEnv.PAYPAL_CANCEL_URL, {
    allowPath: true,
  })
  if (cancelErr) {
    recordClientCredentialIssue(`Client domain required: ${cancelErr}`)
  }

  const pubKey =
    typeof storefrontEnv.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY === "string"
      ? storefrontEnv.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY.trim()
      : ""
  if (
    !/^pk_[A-Za-z0-9_]{24,128}$/.test(pubKey) ||
    pubKey.includes("placeholder") ||
    pubKey === "pk_test"
  ) {
    recordClientCredentialIssue(
      "Production publishable key required: NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY"
    )
  }

  return {
    mode,
    ready: blockers.length === 0,
    architecture_ready:
      mode === "pre-handover"
        ? blockers.length === 0
        : blockers.filter((b) => !pending_client_credentials.includes(b)).length === 0,
    blockers,
    pending_client_credentials,
    warnings,
  }
}

export function parseDotenvText(content) {
  const out = {}
  for (const rawLine of String(content || "").split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eqIdx = line.indexOf("=")
    if (eqIdx <= 0) continue
    const key = line.slice(0, eqIdx).trim()
    let val = line.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    out[key] = val
  }
  return out
}

function runCli() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  const args = process.argv.slice(2)
  let mode = "pre-handover"
  let backendEnvFile = null
  let storefrontEnvFile = null

  for (const arg of args) {
    if (arg === "--mode=go-live") mode = "go-live"
    else if (arg === "--mode=pre-handover") mode = "pre-handover"
    else if (arg.startsWith("--backend-env=")) backendEnvFile = arg.slice("--backend-env=".length)
    else if (arg.startsWith("--storefront-env=")) {
      storefrontEnvFile = arg.slice("--storefront-env=".length)
    } else {
      console.error(
        "Usage: node scripts/verify-production-readiness.mjs [--mode=pre-handover|--mode=go-live] [--backend-env=path] [--storefront-env=path]"
      )
      process.exit(2)
    }
  }

  const backendEnv = backendEnvFile
    ? parseDotenvText(readFileSync(path.resolve(root, backendEnvFile), "utf8"))
    : { ...process.env }
  const storefrontEnv = storefrontEnvFile
    ? parseDotenvText(readFileSync(path.resolve(root, storefrontEnvFile), "utf8"))
    : { ...process.env }

  const report = {
    at: new Date().toISOString(),
    ...validateProductionReadiness({ backendEnv, storefrontEnv, mode }),
  }

  if (existsSync(root)) {
    mkdirSync(path.join(root, ".quality"), { recursive: true })
    writeFileSync(
      path.join(root, ".quality/readiness.json"),
      JSON.stringify(report, null, 2) + "\n"
    )
  }

  console.log(JSON.stringify(report, null, 2))
  process.exitCode = report.ready ? 0 : 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli()
}
