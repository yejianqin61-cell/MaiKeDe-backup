import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import {
  assertSafeRestoreTargetDatabaseUrl,
  buildPgDumpArgs,
  buildPgRestoreArgs,
  createLogicalBackupBundle,
  runBackupRestoreDrill,
  verifyBackupBundle,
} from "../../scripts/backup-restore-drill.mjs"
import { runConcurrencyAndScaleStress } from "../../scripts/stress-invariants.mjs"
import {
  validateHighEntropySecret,
  validateProductionReadiness,
} from "../../scripts/verify-production-readiness.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

function buildValidProductionEnvs() {
  const backendEnv = {
    NODE_ENV: "production",
    JWT_SECRET: "jwt_9Kx4mP7vQ2wL8nR5tY1zB6cF3hJ0sD4gA9uE",
    COOKIE_SECRET: "ck_3Vb8nM1xZ6lK9jH4gF2dS7aP0oI5uY8tR3eW1",
    REFUND_GUARD_SECRET: "rfg_7Qp2wE9rT4yU6iO1aS8dF3gH5jK0lZ9xC4vB",
    REVIEW_IMAGE_SECRET: "rvi_5Nm8bV2cX7zL4kJ9hG1fD6sA3pO0iU5yT8rE",
    MAIKEDE_ENABLE_REDIS: "true",
    REDIS_URL: "rediss://default:StrongRedisPass2026XyZ@redis-prod.maikede.internal:6379",
    DATABASE_URL:
      "postgresql://maikede_app:StrongPgPass2026_Prod99@pg-prod.maikede.internal:5432/maikede_prod?sslmode=verify-full",
    STORE_CORS: "https://shop.maikede.com,https://www.dilee.com",
    ADMIN_CORS: "https://admin.maikede.com",
    AUTH_CORS: "https://shop.maikede.com,https://admin.maikede.com",
    REFUND_OPERATOR_READ_IDS: "usr_merch_ops_1,usr_finance_1",
    REFUND_OPERATOR_WRITE_IDS: "usr_finance_1",
    QUESTION_MODERATOR_READ_IDS: "usr_merch_ops_1",
    QUESTION_MODERATOR_WRITE_IDS: "usr_merch_ops_1",
    SITE_OPS_OPERATOR_READ_IDS: "usr_plat_gov_1",
    SITE_OPS_OPERATOR_WRITE_IDS: "usr_plat_gov_1",
    MERCHANT_OPERATOR_READ_IDS: "usr_merch_ops_1",
    MERCHANT_OPERATOR_WRITE_IDS: "usr_merch_ops_1",
    PLATFORM_ADMIN_READ_IDS: "usr_plat_gov_1",
    PLATFORM_ADMIN_WRITE_IDS: "usr_plat_gov_1",
    MEMBER_OPERATOR_READ_IDS: "usr_plat_gov_1",
    MEMBER_OPERATOR_WRITE_IDS: "usr_plat_gov_1",
    MEMBER_OPERATOR_EXPORT_IDS: "usr_plat_compliance_1",
    PAYPAL_CLIENT_ID: "AZDxjDScFpQtjWTOUtWKbyN_bDt4OgqaF4eYXlewfBP4-8aqX3PiV8e1GWU6liB2CUXlkA59kJXE7M6R",
    PAYPAL_CLIENT_SECRET: "pp_live_8Lm2nB6vC9xZ3kJ7hG4fD1sA5pO0iU8yT2rE",
    PAYPAL_ENVIRONMENT: "live",
    PAYPAL_RETURN_URL: "https://shop.maikede.com/us/checkout?paypal=return",
    PAYPAL_CANCEL_URL: "https://shop.maikede.com/us/checkout?paypal=cancel",
  }

  const storefrontEnv = {
    MEDUSA_BACKEND_URL: "https://api.maikede.com",
    NEXT_PUBLIC_MEDUSA_BACKEND_URL: "https://api.maikede.com",
    NEXT_PUBLIC_BASE_URL: "https://shop.maikede.com",
    NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY:
      "pk_live_98f3a2c7b1e4d6f8a0c2e4b6d8f0a2c4e6b8d0f2a4c6e8b0",
    REVALIDATE_SECRET: "rev_6Hj9kL2mN5bV8cX1zQ4wE7rT0yU3iO6pA9sD",
  }

  return { backendEnv, storefrontEnv }
}

test("production readiness validator accepts hardened multi-instance config and separates pre-handover client credentials from architecture blockers", () => {
  const { backendEnv, storefrontEnv } = buildValidProductionEnvs()
  const fullLive = validateProductionReadiness({ backendEnv, storefrontEnv, mode: "go-live" })
  assert.equal(fullLive.ready, true)
  assert.equal(fullLive.architecture_ready, true)
  assert.deepEqual(fullLive.blockers, [])

  const withoutClientKeys = {
    backendEnv: {
      ...backendEnv,
      PAYPAL_CLIENT_ID: "",
      PAYPAL_CLIENT_SECRET: "",
      PAYPAL_ENVIRONMENT: "sandbox",
    },
    storefrontEnv: {
      ...storefrontEnv,
      NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "pk_test",
    },
  }

  const preHandover = validateProductionReadiness({
    ...withoutClientKeys,
    mode: "pre-handover",
  })
  assert.equal(preHandover.ready, true)
  assert.equal(preHandover.architecture_ready, true)
  assert.equal(preHandover.pending_client_credentials.length, 4)

  const goLiveBlocked = validateProductionReadiness({
    ...withoutClientKeys,
    mode: "go-live",
  })
  assert.equal(goLiveBlocked.ready, false)
  assert.equal(goLiveBlocked.architecture_ready, true)
  assert.equal(goLiveBlocked.blockers.length, 4)
})

test("production readiness validator blocks weak/reused secrets, fake-Redis, non-TLS DB/CORS/URLs and merchant-platform duty-separation overlap", () => {
  assert.match(validateHighEntropySecret("JWT_SECRET", "supersecret_padding_1234567890123456"), /weak/)
  assert.match(validateHighEntropySecret("JWT_SECRET", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"), /entropy/)
  assert.match(validateHighEntropySecret("JWT_SECRET", " short_with_leading_space_123456789012 "), /whitespace/)

  const { backendEnv, storefrontEnv } = buildValidProductionEnvs()
  const broken = validateProductionReadiness({
    mode: "pre-handover",
    backendEnv: {
      ...backendEnv,
      COOKIE_SECRET: backendEnv.JWT_SECRET,
      MAIKEDE_ENABLE_REDIS: "false",
      REDIS_URL: "redis://localhost:6379",
      DATABASE_URL: "postgresql://postgres:short@127.0.0.1:5432/medusa",
      STORE_CORS: "http://shop.maikede.com,https://docs.medusajs.com,*",
      PLATFORM_ADMIN_WRITE_IDS: "usr_merch_ops_1",
    },
    storefrontEnv: {
      ...storefrontEnv,
      MEDUSA_BACKEND_URL: "http://api.maikede.com",
      NEXT_PUBLIC_BASE_URL: "https://shop.maikede.com/subpath?bad=1",
    },
  })

  assert.equal(broken.ready, false)
  assert.ok(broken.blockers.some((b) => b.includes("must not reuse the same secret")))
  assert.ok(broken.blockers.some((b) => b.includes("MAIKEDE_ENABLE_REDIS")))
  assert.ok(broken.blockers.some((b) => b.includes("REDIS_URL must not point to a loopback")))
  assert.ok(broken.blockers.some((b) => b.includes("DATABASE_URL must not point to a loopback")))
  assert.ok(broken.blockers.some((b) => b.includes("STORE_CORS")))
  assert.ok(broken.blockers.some((b) => b.includes("Duty-separation violation")))
  assert.ok(broken.blockers.some((b) => b.includes("MEDUSA_BACKEND_URL must use https://")))
  assert.ok(broken.blockers.some((b) => b.includes("NEXT_PUBLIC_BASE_URL must be a bare https://")))
})

test("medusa-config wires distributed cache-redis, event-bus-redis, locking-redis and workflow-engine-redis behind MAIKEDE_ENABLE_REDIS", () => {
  const configSource = readFileSync(
    path.join(root, "maikede-backend/apps/backend/medusa-config.ts"),
    "utf8"
  )
  assert.match(configSource, /MAIKEDE_ENABLE_REDIS === "true"/)
  assert.match(configSource, /@medusajs\/medusa\/cache-redis/)
  assert.match(configSource, /@medusajs\/medusa\/event-bus-redis/)
  assert.match(configSource, /@medusajs\/medusa\/locking-redis/)
  assert.match(configSource, /@medusajs\/medusa\/workflow-engine-redis/)
})

test("backup-restore drill enforces pg_restore production isolation, blocks path-traversal manifests and passes full SHA-256 tamper & reconciliation drill", () => {
  assert.throws(
    () =>
      assertSafeRestoreTargetDatabaseUrl("postgresql://u:p@db.internal:5432/maikede_prod", {
        MAIKEDE_RESTORE_DRILL_CONFIRMED: "1",
      }),
    /_restore_ or _drill_ isolation suffix/
  )
  assert.throws(
    () =>
      assertSafeRestoreTargetDatabaseUrl(
        "postgresql://u:p@db.internal:5432/maikede_restore_20261212",
        {}
      ),
    /MAIKEDE_RESTORE_DRILL_CONFIRMED=1/
  )
  assert.throws(
    () =>
      assertSafeRestoreTargetDatabaseUrl(
        "postgresql://u:p@db.internal:5432/maikede_restore_20261212",
        {
          MAIKEDE_RESTORE_DRILL_CONFIRMED: "1",
          PRODUCTION_DATABASE_URL: "postgresql://u:p@db.internal:5432/maikede_restore_20261212",
        }
      ),
    /matches PRODUCTION_DATABASE_URL/
  )

  const dumpArgs = buildPgDumpArgs({
    sourceDatabaseUrl: "postgresql://u:p@db.internal:5432/maikede_prod",
    outputDumpFile: "/backups/maikede-20261212.dump",
  })
  assert.ok(dumpArgs.includes("--format=custom"))

  const restoreArgs = buildPgRestoreArgs({
    targetDatabaseUrl: "postgresql://u:p@db.internal:5432/maikede_drill_20261212",
    inputDumpFile: "/backups/maikede-20261212.dump",
    env: { MAIKEDE_RESTORE_DRILL_CONFIRMED: "1" },
  })
  assert.ok(restoreArgs.includes("--single-transaction"))

  const tmp = mkdtempSync(path.join(os.tmpdir(), "maikede-traversal-test-"))
  try {
    const key = "signing_key_32_bytes_minimum_for_manifest_test_01"
    createLogicalBackupBundle({
      bundleDir: tmp,
      tables: { orders: [] },
      signingKey: key,
    })
    const manifestPath = path.join(tmp, "manifest.json")
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
    manifest.entries[0].relative_path = "../outside.json"
    writeFileSync(manifestPath, JSON.stringify(manifest))
    const check = verifyBackupBundle({ bundleDir: tmp, signingKey: key })
    assert.equal(check.ok, false)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }

  const drillOutcome = runBackupRestoreDrill()
  assert.equal(drillOutcome.passed, true)
  assert.equal(drillOutcome.ledger_summary.usd_net_minor, "20900")
  assert.equal(drillOutcome.ledger_summary.eur_net_minor, "10000")
})

test("high-concurrency stress harness preserves coupon budgets, after-sales ceilings, TOCTOU unpaid sweeps, audit locks and 1200-order sales ledgers", async () => {
  const stress = await runConcurrencyAndScaleStress()
  assert.equal(stress.passed, true)
  assert.equal(stress.scenarios.length, 5)
})
