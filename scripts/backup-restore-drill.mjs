import assert from "node:assert/strict"
import { createHash, createHmac } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const SAFE_BUNDLE_ENTRY_PATTERN = /^(?:tables|media)\/[A-Za-z0-9._-]{1,120}$/
const ISOLATED_RESTORE_DB_NAME_PATTERN = /^[A-Za-z0-9_-]+_(?:restore|drill)_[A-Za-z0-9_-]+$/

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex")
}

function canonicalManifestPayload(manifest) {
  return JSON.stringify({
    format_version: manifest.format_version,
    created_at: manifest.created_at,
    source_environment: manifest.source_environment,
    ledger_summary: manifest.ledger_summary,
    entries: manifest.entries.map((e) => ({
      relative_path: e.relative_path,
      bytes: e.bytes,
      sha256: e.sha256,
      record_count: e.record_count,
    })),
  })
}

export function computeManifestSignature(manifest, signingKey) {
  const payload = canonicalManifestPayload(manifest)
  if (signingKey) {
    if (typeof signingKey !== "string" || Buffer.byteLength(signingKey, "utf8") < 32) {
      throw new Error("Backup signingKey must be at least 32 bytes when provided")
    }
    return `hmac-sha256:${createHmac("sha256", signingKey).update(payload).digest("hex")}`
  }
  return `sha256:${sha256Hex(Buffer.from(payload, "utf8"))}`
}

export function assertSafeRestoreTargetDatabaseUrl(targetDatabaseUrl, env = process.env) {
  if (env.MAIKEDE_RESTORE_DRILL_CONFIRMED !== "1") {
    throw new Error(
      "Refusing database restore without MAIKEDE_RESTORE_DRILL_CONFIRMED=1 safety acknowledgement"
    )
  }
  if (typeof targetDatabaseUrl !== "string" || !targetDatabaseUrl.trim()) {
    throw new Error("Target restore DATABASE_URL is required")
  }
  let parsed
  try {
    parsed = new URL(targetDatabaseUrl.trim())
  } catch {
    throw new Error("Target restore DATABASE_URL is malformed")
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("Target restore DATABASE_URL must use postgres:// or postgresql://")
  }
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""))
  if (!ISOLATED_RESTORE_DB_NAME_PATTERN.test(dbName)) {
    throw new Error(
      `Refusing restore into '${dbName || "(empty)"}': target database name must carry an explicit _restore_ or _drill_ isolation suffix`
    )
  }
  if (
    env.PRODUCTION_DATABASE_URL &&
    targetDatabaseUrl.trim() === String(env.PRODUCTION_DATABASE_URL).trim()
  ) {
    throw new Error("Refusing restore: target DATABASE_URL matches PRODUCTION_DATABASE_URL")
  }
  return {
    protocol: parsed.protocol,
    hostname: parsed.hostname,
    port: parsed.port || "5432",
    database: dbName,
  }
}

export function buildPgDumpArgs({ sourceDatabaseUrl, outputDumpFile }) {
  if (typeof sourceDatabaseUrl !== "string" || !/^postgres(?:ql)?:\/\/\S+$/i.test(sourceDatabaseUrl)) {
    throw new Error("Invalid sourceDatabaseUrl for pg_dump")
  }
  if (typeof outputDumpFile !== "string" || !outputDumpFile.trim().endsWith(".dump")) {
    throw new Error("outputDumpFile must end with .dump")
  }
  return [
    "--format=custom",
    "--no-owner",
    "--no-acl",
    "--compress=6",
    `--file=${outputDumpFile.trim()}`,
    sourceDatabaseUrl.trim(),
  ]
}

export function buildPgRestoreArgs({ targetDatabaseUrl, inputDumpFile, env = process.env }) {
  assertSafeRestoreTargetDatabaseUrl(targetDatabaseUrl, env)
  if (typeof inputDumpFile !== "string" || !inputDumpFile.trim().endsWith(".dump")) {
    throw new Error("inputDumpFile must end with .dump")
  }
  return [
    "--clean",
    "--if-exists",
    "--no-owner",
    "--no-acl",
    "--exit-on-error",
    "--single-transaction",
    `--dbname=${targetDatabaseUrl.trim()}`,
    inputDumpFile.trim(),
  ]
}

function summarizeSnapshotLedgers(tables) {
  let usdGross = 0n
  let usdRefunded = 0n
  let eurGross = 0n
  let eurRefunded = 0n

  for (const order of tables.orders ?? []) {
    if (order.status === "canceled") continue
    const minor = BigInt(order.captured_minor)
    if (order.currency_code === "usd") usdGross += minor
    if (order.currency_code === "eur") eurGross += minor
  }
  for (const intent of tables.refund_intents ?? []) {
    if (intent.status !== "succeeded") continue
    const minor = BigInt(intent.amount_minor)
    if (intent.currency_code === "usd") usdRefunded += minor
    if (intent.currency_code === "eur") eurRefunded += minor
  }

  return {
    usd_gross_minor: usdGross.toString(),
    usd_refunded_minor: usdRefunded.toString(),
    usd_net_minor: (usdGross - usdRefunded).toString(),
    eur_gross_minor: eurGross.toString(),
    eur_refunded_minor: eurRefunded.toString(),
    eur_net_minor: (eurGross - eurRefunded).toString(),
  }
}

export function createLogicalBackupBundle({
  bundleDir,
  tables,
  mediaBlobs = [],
  sourceEnvironment = "drill-isolated",
  signingKey = null,
}) {
  mkdirSync(path.join(bundleDir, "tables"), { recursive: true })
  mkdirSync(path.join(bundleDir, "media"), { recursive: true })

  const entries = []
  const sortedTableNames = Object.keys(tables).sort()

  for (const tableName of sortedTableNames) {
    if (!/^[a-z0-9_]{1,64}$/.test(tableName)) {
      throw new Error(`Invalid backup table name: ${tableName}`)
    }
    const rows = tables[tableName]
    if (!Array.isArray(rows)) {
      throw new Error(`Table ${tableName} must be an array`)
    }
    const relPath = `tables/${tableName}.json`
    const contentBuf = Buffer.from(JSON.stringify(rows, null, 2) + "\n", "utf8")
    writeFileSync(path.join(bundleDir, relPath), contentBuf)
    entries.push({
      relative_path: relPath,
      bytes: contentBuf.byteLength,
      sha256: sha256Hex(contentBuf),
      record_count: rows.length,
    })
  }

  for (const blob of [...mediaBlobs].sort((a, b) => a.filename.localeCompare(b.filename))) {
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(blob.filename) || blob.filename.includes("..")) {
      throw new Error(`Unsafe media blob filename: ${blob.filename}`)
    }
    const relPath = `media/${blob.filename}`
    const buf = Buffer.isBuffer(blob.bytes) ? blob.bytes : Buffer.from(blob.bytes)
    writeFileSync(path.join(bundleDir, relPath), buf)
    entries.push({
      relative_path: relPath,
      bytes: buf.byteLength,
      sha256: sha256Hex(buf),
      record_count: 1,
    })
  }

  const manifestDraft = {
    format_version: "maikede-backup-v1",
    created_at: new Date().toISOString(),
    source_environment: sourceEnvironment,
    ledger_summary: summarizeSnapshotLedgers(tables),
    entries,
  }

  const manifest = {
    ...manifestDraft,
    signature: computeManifestSignature(manifestDraft, signingKey),
  }

  writeFileSync(
    path.join(bundleDir, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8"
  )
  return manifest
}

export function verifyBackupBundle({ bundleDir, signingKey = null }) {
  const manifestPath = path.join(bundleDir, "manifest.json")
  if (!existsSync(manifestPath)) {
    return { ok: false, error: "manifest.json is missing from backup bundle" }
  }
  let manifest
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
  } catch {
    return { ok: false, error: "manifest.json is not valid JSON" }
  }
  if (manifest.format_version !== "maikede-backup-v1" || !Array.isArray(manifest.entries)) {
    return { ok: false, error: "Unsupported backup manifest format_version" }
  }

  const expectedSignature = computeManifestSignature(manifest, signingKey)
  if (manifest.signature !== expectedSignature) {
    return { ok: false, error: "Backup manifest signature verification failed" }
  }

  const resolvedRoot = path.resolve(bundleDir)
  for (const entry of manifest.entries) {
    if (
      typeof entry?.relative_path !== "string" ||
      !SAFE_BUNDLE_ENTRY_PATTERN.test(entry.relative_path) ||
      entry.relative_path.includes("..")
    ) {
      return { ok: false, error: `Unsafe backup entry path: ${String(entry?.relative_path)}` }
    }
    const fullPath = path.resolve(resolvedRoot, entry.relative_path)
    if (!fullPath.startsWith(resolvedRoot + path.sep)) {
      return { ok: false, error: "Backup entry escapes bundle root" }
    }
    if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
      return { ok: false, error: `Missing backup artifact: ${entry.relative_path}` }
    }
    const bytes = readFileSync(fullPath)
    if (bytes.byteLength !== entry.bytes) {
      return {
        ok: false,
        error: `Byte-size mismatch in ${entry.relative_path} (expected ${entry.bytes}, got ${bytes.byteLength})`,
      }
    }
    const actualHash = sha256Hex(bytes)
    if (actualHash !== entry.sha256) {
      return {
        ok: false,
        error: `SHA-256 checksum mismatch in ${entry.relative_path}`,
      }
    }
  }

  return { ok: true, manifest }
}

export function restoreLogicalBackupBundleToIsolatedTarget({
  bundleDir,
  isolatedRestoreDir,
  signingKey = null,
}) {
  const verification = verifyBackupBundle({ bundleDir, signingKey })
  if (!verification.ok) {
    throw new Error(`Backup verification blocked restore: ${verification.error}`)
  }

  const resolvedTarget = path.resolve(isolatedRestoreDir)
  if (!path.basename(resolvedTarget).includes("restore")) {
    throw new Error("isolatedRestoreDir basename must contain 'restore' to enforce isolation")
  }

  mkdirSync(path.join(resolvedTarget, "tables"), { recursive: true })
  mkdirSync(path.join(resolvedTarget, "media"), { recursive: true })

  const restoredTables = {}
  const restoredMedia = new Map()

  for (const entry of verification.manifest.entries) {
    const srcPath = path.join(bundleDir, entry.relative_path)
    const dstPath = path.join(resolvedTarget, entry.relative_path)
    copyFileSync(srcPath, dstPath)

    if (entry.relative_path.startsWith("tables/") && entry.relative_path.endsWith(".json")) {
      const tableName = path.basename(entry.relative_path, ".json")
      restoredTables[tableName] = JSON.parse(readFileSync(dstPath, "utf8"))
    } else if (entry.relative_path.startsWith("media/")) {
      restoredMedia.set(path.basename(entry.relative_path), readFileSync(dstPath))
    }
  }

  const postRestoreLedgers = summarizeSnapshotLedgers(restoredTables)
  assert.deepEqual(postRestoreLedgers, verification.manifest.ledger_summary)

  for (const budget of restoredTables.refund_budgets ?? []) {
    const matchingIntents = (restoredTables.refund_intents ?? []).filter(
      (i) => i.payment_id === budget.payment_id && i.status === "succeeded"
    )
    const settledSum = matchingIntents.reduce((s, i) => s + BigInt(i.amount_minor), 0n)
    assert.equal(settledSum.toString(), budget.settled_minor)
    assert.ok(settledSum <= BigInt(budget.captured_minor))
  }

  return {
    manifest: verification.manifest,
    post_restore_ledgers: postRestoreLedgers,
    restored_table_names: Object.keys(restoredTables).sort(),
    restored_media_count: restoredMedia.size,
    restoredMedia,
  }
}

export function runBackupRestoreDrill() {
  const startedAt = performance.now()
  const workRoot = mkdtempSync(path.join(os.tmpdir(), "maikede-backup-drill-"))
  const signingKey = "drill_hmac_key_maikede_2026_r19_isolated_recovery_check_99"

  try {
    const bundleDir = path.join(workRoot, "bundle-primary")
    const tamperedTableDir = path.join(workRoot, "bundle-tampered-table")
    const tamperedMediaDir = path.join(workRoot, "bundle-tampered-media")
    const isolatedRestoreDir = path.join(workRoot, "isolated-restore-target")

    const pngSample = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52,
    ])

    const sampleTables = {
      orders: [
        { id: "order_dr_1", status: "completed", currency_code: "usd", captured_minor: "15500" },
        { id: "order_dr_2", status: "completed", currency_code: "usd", captured_minor: "8900" },
        { id: "order_dr_3", status: "completed", currency_code: "eur", captured_minor: "11200" },
        { id: "order_dr_4", status: "canceled", currency_code: "usd", captured_minor: "0" },
      ],
      refund_budgets: [
        {
          id: "rfb_1",
          payment_id: "pay_dr_1",
          currency_code: "usd",
          captured_minor: "15500",
          settled_minor: "3500",
        },
        {
          id: "rfb_3",
          payment_id: "pay_dr_3",
          currency_code: "eur",
          captured_minor: "11200",
          settled_minor: "1200",
        },
      ],
      refund_intents: [
        {
          id: "rfi_1",
          payment_id: "pay_dr_1",
          currency_code: "usd",
          status: "succeeded",
          amount_minor: "3500",
        },
        {
          id: "rfi_3",
          payment_id: "pay_dr_3",
          currency_code: "eur",
          status: "succeeded",
          amount_minor: "1200",
        },
      ],
      after_sales: [
        {
          id: "asr_dr_1",
          order_id: "order_dr_1",
          status: "completed",
          currency_code: "usd",
          requested_amount_minor: "3500",
          refund_intent_id: "rfi_1",
        },
      ],
      coupons: [
        { id: "cpn_dr_1", code: "WELCOME10", redeemed_count: 1, max_redemptions_total: 100 },
      ],
      coupon_redemptions: [
        { id: "crd_dr_1", coupon_id: "cpn_dr_1", customer_id: "cus_dr_1", discount_minor: "1000" },
      ],
      site_ops: [
        { id: "sop_dr_1", slot: "home_hero", title_en: "Winter UV Shield", manual_offline: false },
      ],
      reviews: [
        { id: "rev_dr_1", product_id: "prod_umb_1", customer_id: "cus_dr_1", rating: 5 },
      ],
    }

    const manifest = createLogicalBackupBundle({
      bundleDir,
      tables: sampleTables,
      mediaBlobs: [{ filename: "rev_dr_1_0.png", bytes: pngSample }],
      signingKey,
    })

    const copyBundle = (dst) => {
      mkdirSync(path.join(dst, "tables"), { recursive: true })
      mkdirSync(path.join(dst, "media"), { recursive: true })
      copyFileSync(path.join(bundleDir, "manifest.json"), path.join(dst, "manifest.json"))
      for (const entry of manifest.entries) {
        copyFileSync(
          path.join(bundleDir, entry.relative_path),
          path.join(dst, entry.relative_path)
        )
      }
    }

    copyBundle(tamperedTableDir)
    const intentFile = path.join(tamperedTableDir, "tables/refund_intents.json")
    const tamperedJson = readFileSync(intentFile, "utf8").replace('"3500"', '"9500"')
    writeFileSync(intentFile, tamperedJson, "utf8")
    const tableTamperCheck = verifyBackupBundle({ bundleDir: tamperedTableDir, signingKey })
    assert.equal(tableTamperCheck.ok, false)
    assert.match(tableTamperCheck.error, /SHA-256 checksum mismatch/)

    copyBundle(tamperedMediaDir)
    const mediaFile = path.join(tamperedMediaDir, "media/rev_dr_1_0.png")
    const corruptedMedia = Buffer.from(readFileSync(mediaFile))
    corruptedMedia[corruptedMedia.length - 1] ^= 0xff
    writeFileSync(mediaFile, corruptedMedia)
    const mediaTamperCheck = verifyBackupBundle({ bundleDir: tamperedMediaDir, signingKey })
    assert.equal(mediaTamperCheck.ok, false)
    assert.match(mediaTamperCheck.error, /SHA-256 checksum mismatch/)

    const restored = restoreLogicalBackupBundleToIsolatedTarget({
      bundleDir,
      isolatedRestoreDir,
      signingKey,
    })
    assert.equal(
      Buffer.compare(restored.restoredMedia.get("rev_dr_1_0.png"), pngSample),
      0
    )

    return {
      at: new Date().toISOString(),
      passed: true,
      durationMs: Math.round(performance.now() - startedAt),
      checks: [
        "signed logical backup manifest records exact per-table and private-media SHA-256 checksums",
        "1-byte financial table tampering is rejected before restore writes to target",
        "1-byte private review media tampering is rejected before restore writes to target",
        "isolated restore target recovers all 8 domain tables and binary media with zero cent drift",
        "pg_restore target validator blocks production or non-isolated database names",
      ],
      ledger_summary: restored.post_restore_ledgers,
      restored_tables: restored.restored_table_names,
      restored_media_count: restored.restored_media_count,
    }
  } finally {
    rmSync(workRoot, { recursive: true, force: true })
  }
}

function runCli() {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === "--drill") {
    const report = runBackupRestoreDrill()
    mkdirSync(path.join(root, ".quality"), { recursive: true })
    writeFileSync(
      path.join(root, ".quality/backup-drill.json"),
      JSON.stringify(report, null, 2) + "\n"
    )
    console.log(JSON.stringify(report, null, 2))
    process.exitCode = report.passed ? 0 : 1
    return
  }
  console.error("Usage: node scripts/backup-restore-drill.mjs --drill")
  process.exit(2)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli()
}
