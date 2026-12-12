import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import {
  assertSafeRestoreTargetDatabaseUrl,
  buildPgDumpArgs,
  buildPgRestoreArgs,
  computeManifestSignature,
  createLogicalBackupBundle,
  restoreLogicalBackupBundleToIsolatedTarget,
  runBackupRestoreDrill,
  verifyBackupBundle,
} from "../../scripts/backup-restore-drill.mjs"
import { runConcurrencyAndScaleStress } from "../../scripts/stress-invariants.mjs"
import {
  parseDotenvText,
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

test("readiness validator blocks IPv4/IPv6 loopback variants, private public-URL hosts, split backend origins, control-char URLs and dotenv injection", () => {
  const { backendEnv, storefrontEnv } = buildValidProductionEnvs()

  for (const sneakyLoopback of [
    "https://127.0.0.2",
    "https://0177.0.0.1",
    "https://2130706433",
    "https://0.0.0.0",
    "https://0.1.2.3",
    "https://169.254.169.254",
    "https://[::1]",
    "https://[::]",
    "https://[::ffff:127.0.0.1]",
    "https://[::ffff:0.0.0.0]",
    "https://[fe80::1]",
    "https://localhost.",
    "https://api.localhost.",
    "https://redis.local",
    "https://singlelabel",
    "https://shop.invalid",
  ]) {
    const res = validateProductionReadiness({
      mode: "pre-handover",
      backendEnv,
      storefrontEnv: { ...storefrontEnv, NEXT_PUBLIC_BASE_URL: sneakyLoopback },
    })
    assert.equal(res.ready, false, `Expected ${sneakyLoopback} to be rejected`)
  }

  for (const sneakyRedisLoopback of [
    "rediss://127.0.0.2:6379",
    "rediss://[::ffff:127.0.0.1]:6379",
    "rediss://[::]:6379",
    "rediss://0.0.0.0:6379",
    "rediss://localhost.:6379",
    "rediss://redis:6379",
    "rediss://redis.local:6379",
    "rediss://redis\n-prod.maikede.internal:6379",
  ]) {
    const res = validateProductionReadiness({
      mode: "pre-handover",
      backendEnv: { ...backendEnv, REDIS_URL: sneakyRedisLoopback },
      storefrontEnv,
    })
    assert.equal(res.ready, false, `Expected REDIS_URL ${JSON.stringify(sneakyRedisLoopback)} to fail`)
  }

  for (const privatePublicUrl of [
    "https://10.0.0.15",
    "https://172.20.1.4",
    "https://192.168.1.9",
    "https://[fd12:3456::1]",
    "https://api.maikede.internal",
  ]) {
    const res = validateProductionReadiness({
      mode: "pre-handover",
      backendEnv,
      storefrontEnv: {
        ...storefrontEnv,
        MEDUSA_BACKEND_URL: privatePublicUrl,
        NEXT_PUBLIC_MEDUSA_BACKEND_URL: privatePublicUrl,
      },
    })
    assert.equal(res.ready, false, `Expected private public URL ${privatePublicUrl} to fail`)
  }

  const splitOrigin = validateProductionReadiness({
    mode: "pre-handover",
    backendEnv,
    storefrontEnv: {
      ...storefrontEnv,
      MEDUSA_BACKEND_URL: "https://api-primary.maikede.com",
      NEXT_PUBLIC_MEDUSA_BACKEND_URL: "https://api-secondary.maikede.com",
    },
  })
  assert.equal(splitOrigin.ready, false)
  assert.ok(splitOrigin.blockers.some((b) => b.includes("same HTTPS origin")))

  const parsedEnv = parseDotenvText(
    [
      "\uFEFF# production dotenv",
      "export NODE_ENV=production # inline comment stripped",
      'JWT_SECRET="jwt_#hash_inside_quotes_preserved=1" # rotational comment',
      "COOKIE_SECRET='ck_single_#hash_preserved=2' # comment",
      "DATABASE_URL=postgresql://u:p@pg.maikede.internal:5432/prod?sslmode=verify-full&connect_timeout=10",
      "__proto__=polluted",
      "constructor=polluted",
      "prototype=polluted",
    ].join("\n")
  )
  assert.equal(parsedEnv.NODE_ENV, "production")
  assert.equal(parsedEnv.JWT_SECRET, "jwt_#hash_inside_quotes_preserved=1")
  assert.equal(parsedEnv.COOKIE_SECRET, "ck_single_#hash_preserved=2")
  assert.equal(
    parsedEnv.DATABASE_URL,
    "postgresql://u:p@pg.maikede.internal:5432/prod?sslmode=verify-full&connect_timeout=10"
  )
  assert.equal(Object.prototype.hasOwnProperty.call(parsedEnv, "__proto__"), false)
  assert.equal(Object.prototype.hasOwnProperty.call(parsedEnv, "constructor"), false)
  assert.equal(({}).polluted, undefined)

  assert.throws(() => parseDotenvText('JWT_SECRET="unterminated'), /Unterminated quoted/)
  assert.throws(() => parseDotenvText('JWT_SECRET="closed" trailing_garbage'), /Unexpected trailing/)
})

test("medusa-config fails fast when MAIKEDE_ENABLE_REDIS=true has missing, control-char, or non-redis REDIS_URL", () => {
  const requireBackend = createRequire(path.join(root, "maikede-backend/package.json"))
  const ts = requireBackend("typescript")
  const source = readFileSync(
    path.join(root, "maikede-backend/apps/backend/medusa-config.ts"),
    "utf8"
  )
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText

  const evaluateConfig = (env) => {
    const fixtureModule = { exports: {} }
    const utils = { loadEnv() {}, defineConfig: (cfg) => cfg }
    const req = (spec) => (spec === "node:path" ? path : utils)
    new Function("require", "module", "exports", "process", transpiled)(
      req,
      fixtureModule,
      fixtureModule.exports,
      { env, cwd: () => "/tmp/maikede-cfg-test" }
    )
    return fixtureModule.exports
  }

  const validCfg = evaluateConfig({
    NODE_ENV: "production",
    MAIKEDE_ENABLE_REDIS: "true",
    REDIS_URL: "rediss://default:pass@redis.maikede.internal:6379",
  })
  assert.equal(
    validCfg.projectConfig.redisUrl,
    "rediss://default:pass@redis.maikede.internal:6379"
  )
  assert.equal(
    validCfg.modules.some((m) => m.resolve === "@medusajs/medusa/locking"),
    true
  )

  for (const badRedisUrl of [
    "",
    "   ",
    "https://redis.maikede.internal:6379",
    "rediss://redis\u0000.maikede.internal:6379",
    "rediss://bad url with spaces:6379",
    "not-a-url",
  ]) {
    assert.throws(
      () =>
        evaluateConfig({
          NODE_ENV: "production",
          MAIKEDE_ENABLE_REDIS: "true",
          REDIS_URL: badRedisUrl,
        }),
      /MAIKEDE_ENABLE_REDIS=true requires/
    )
  }
})

test("backup-restore hardens pg_dump/pg_restore option injection, symlink escapes, unlisted bundle files, duplicate entries and prototype-pollution tables", () => {
  for (const badDumpPath of [
    "--create.dump",
    "-f/tmp/evil.dump",
    "/backups/-option.dump",
    "../escape/prod.dump",
    "/backups/bad\u0000.dump",
    "/backups/.dump",
  ]) {
    assert.throws(
      () =>
        buildPgDumpArgs({
          sourceDatabaseUrl: "postgresql://u:p@db.internal:5432/maikede_prod",
          outputDumpFile: badDumpPath,
        }),
      /outputDumpFile/
    )
    assert.throws(
      () =>
        buildPgRestoreArgs({
          targetDatabaseUrl: "postgresql://u:p@db.internal:5432/maikede_drill_1",
          inputDumpFile: badDumpPath,
          env: { MAIKEDE_RESTORE_DRILL_CONFIRMED: "1" },
        }),
      /inputDumpFile/
    )
  }

  for (const badPgUrl of [
    "postgresql://u:p@db.internal:5432/maikede_drill_1\n--clean",
    "postgresql://u:p@db.internal:5432/maikede_drill_1\u0000",
    "postgresql://u:p@db.internal:5432/",
  ]) {
    assert.throws(() =>
      assertSafeRestoreTargetDatabaseUrl(badPgUrl, { MAIKEDE_RESTORE_DRILL_CONFIRMED: "1" })
    )
  }

  assert.throws(
    () =>
      assertSafeRestoreTargetDatabaseUrl(
        "postgresql://drill_user:pw2@DB.INTERNAL:5432/maikede_drill_shared",
        {
          MAIKEDE_RESTORE_DRILL_CONFIRMED: "1",
          PRODUCTION_DATABASE_URL:
            "postgresql://prod_user:pw1@db.internal:5432/maikede_drill_shared?sslmode=verify-full",
        }
      ),
    /matches PRODUCTION_DATABASE_URL/
  )

  for (const forbiddenTable of ["__proto__", "constructor", "prototype"]) {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "maikede-proto-bundle-"))
    try {
      const tables = Object.create(null)
      tables[forbiddenTable] = []
      assert.throws(
        () => createLogicalBackupBundle({ bundleDir: tmp, tables }),
        /Invalid backup table name/
      )
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "maikede-symlink-bundle-"))
  try {
    const key = "signing_key_32_bytes_minimum_for_manifest_test_02"
    const bundleDir = path.join(tmpRoot, "bundle")
    const outsideSecret = path.join(tmpRoot, "outside-secret.json")
    writeFileSync(outsideSecret, "[]\n", "utf8")

    createLogicalBackupBundle({
      bundleDir,
      tables: { orders: [] },
      signingKey: key,
    })

    const extraPoison = path.join(bundleDir, "tables/unlisted_poison.json")
    writeFileSync(extraPoison, "[]\n", "utf8")
    const extraCheck = verifyBackupBundle({ bundleDir, signingKey: key })
    assert.equal(extraCheck.ok, false)
    assert.match(extraCheck.error, /Unlisted/)
    rmSync(extraPoison, { force: true })

    const manifestPath = path.join(bundleDir, "manifest.json")
    const origManifest = JSON.parse(readFileSync(manifestPath, "utf8"))
    const dupManifest = {
      ...origManifest,
      entries: [origManifest.entries[0], origManifest.entries[0]],
    }
    dupManifest.signature = computeManifestSignature(dupManifest, key)
    writeFileSync(manifestPath, JSON.stringify(dupManifest))
    const dupCheck = verifyBackupBundle({ bundleDir, signingKey: key })
    assert.equal(dupCheck.ok, false)
    assert.match(dupCheck.error, /Duplicate backup entry/)
    writeFileSync(manifestPath, JSON.stringify(origManifest))

    const ordersPath = path.join(bundleDir, "tables/orders.json")
    rmSync(ordersPath)
    symlinkSync(outsideSecret, ordersPath)
    const symlinkCheck = verifyBackupBundle({ bundleDir, signingKey: key })
    assert.equal(symlinkCheck.ok, false)
    assert.match(symlinkCheck.error, /symlinks forbidden/)
    assert.throws(
      () =>
        restoreLogicalBackupBundleToIsolatedTarget({
          bundleDir,
          isolatedRestoreDir: path.join(tmpRoot, "isolated-restore"),
          signingKey: key,
        }),
      /symlinks forbidden/
    )
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})
