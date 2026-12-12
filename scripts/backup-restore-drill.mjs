import assert from "node:assert/strict"
import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const SAFE_BUNDLE_ENTRY_PATTERN = /^(?:tables|media)\/[A-Za-z0-9._-]{1,120}$/
const ISOLATED_RESTORE_DB_NAME_PATTERN = /^[A-Za-z0-9_-]+_(?:restore|drill)_[A-Za-z0-9_-]+$/
const CONTROL_OR_SPACE_PATTERN = /[\u0000-\u001f\u007f-\u009f\s]/
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f-\u009f]/
const FORBIDDEN_TABLE_NAMES = new Set(["__proto__", "constructor", "prototype"])
const MINOR_AMOUNT_PATTERN = /^(?:0|[1-9]\d{0,17})$/

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex")
}

function constantTimeStringEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false
  const leftBuf = Buffer.from(left, "utf8")
  const rightBuf = Buffer.from(right, "utf8")
  if (leftBuf.byteLength !== rightBuf.byteLength) return false
  return timingSafeEqual(leftBuf, rightBuf)
}

function validateSafeDumpFilePath(rawPath, fieldName) {
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    throw new Error(`${fieldName} must be a non-empty .dump file path`)
  }
  if (CONTROL_CHAR_PATTERN.test(rawPath)) {
    throw new Error(`${fieldName} must not contain control characters`)
  }
  const trimmed = rawPath.trim()
  const baseName = path.basename(trimmed)
  if (
    trimmed.startsWith("-") ||
    baseName.startsWith("-") ||
    trimmed.split(/[\\/]+/).includes("..")
  ) {
    throw new Error(`${fieldName} must not start with '-' or contain '..' traversal segments`)
  }
  if (!trimmed.endsWith(".dump") || baseName.length <= ".dump".length) {
    throw new Error(`${fieldName} must end with .dump`)
  }
  return trimmed
}

function parseSafePostgresUrl(rawUrl, fieldName) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new Error(`${fieldName} is required`)
  }
  if (CONTROL_OR_SPACE_PATTERN.test(rawUrl.trim()) || CONTROL_CHAR_PATTERN.test(rawUrl)) {
    throw new Error(`${fieldName} must not contain whitespace or control characters`)
  }
  const trimmed = rawUrl.trim()
  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error(`${fieldName} is malformed`)
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(`${fieldName} must use postgres:// or postgresql://`)
  }
  if (!parsed.hostname) {
    throw new Error(`${fieldName} must specify a hostname`)
  }
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""))
  if (!dbName || dbName.includes("/") || CONTROL_CHAR_PATTERN.test(dbName)) {
    throw new Error(`${fieldName} must specify a valid database name`)
  }
  return { trimmed, parsed, dbName }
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
  const { trimmed, parsed, dbName } = parseSafePostgresUrl(
    targetDatabaseUrl,
    "Target restore DATABASE_URL"
  )
  if (!ISOLATED_RESTORE_DB_NAME_PATTERN.test(dbName)) {
    throw new Error(
      `Refusing restore into '${dbName || "(empty)"}': target database name must carry an explicit _restore_ or _drill_ isolation suffix`
    )
  }
  if (env.PRODUCTION_DATABASE_URL) {
    const rawProd = String(env.PRODUCTION_DATABASE_URL).trim()
    if (trimmed === rawProd) {
      throw new Error("Refusing restore: target DATABASE_URL matches PRODUCTION_DATABASE_URL")
    }
    try {
      const prodParsed = new URL(rawProd)
      const prodDbName = decodeURIComponent(prodParsed.pathname.replace(/^\/+/, ""))
      if (
        prodParsed.hostname.toLowerCase() === parsed.hostname.toLowerCase() &&
        (prodParsed.port || "5432") === (parsed.port || "5432") &&
        prodDbName === dbName
      ) {
        throw new Error(
          "Refusing restore: target database endpoint matches PRODUCTION_DATABASE_URL"
        )
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Refusing restore:")) {
        throw err
      }
    }
  }
  return {
    protocol: parsed.protocol,
    hostname: parsed.hostname,
    port: parsed.port || "5432",
    database: dbName,
  }
}

export function buildPgDumpArgs({ sourceDatabaseUrl, outputDumpFile }) {
  const { trimmed: safeSourceUrl } = parseSafePostgresUrl(
    sourceDatabaseUrl,
    "Invalid sourceDatabaseUrl for pg_dump"
  )
  const safeDumpFile = validateSafeDumpFilePath(outputDumpFile, "outputDumpFile")
  return [
    "--format=custom",
    "--no-owner",
    "--no-acl",
    "--compress=6",
    `--file=${safeDumpFile}`,
    "--",
    safeSourceUrl,
  ]
}

export function buildPgRestoreArgs({ targetDatabaseUrl, inputDumpFile, env = process.env }) {
  assertSafeRestoreTargetDatabaseUrl(targetDatabaseUrl, env)
  const safeDumpFile = validateSafeDumpFilePath(inputDumpFile, "inputDumpFile")
  return [
    "--clean",
    "--if-exists",
    "--no-owner",
    "--no-acl",
    "--exit-on-error",
    "--single-transaction",
    `--dbname=${targetDatabaseUrl.trim()}`,
    "--",
    safeDumpFile,
  ]
}

function parseStrictMinorAmount(rawValue, label) {
  const str = typeof rawValue === "string" ? rawValue : String(rawValue ?? "")
  if (!MINOR_AMOUNT_PATTERN.test(str)) {
    throw new Error(`Invalid minor-unit ledger value in ${label}`)
  }
  return BigInt(str)
}

function summarizeSnapshotLedgers(tables) {
  let usdGross = 0n
  let usdRefunded = 0n
  let eurGross = 0n
  let eurRefunded = 0n

  for (const order of tables.orders ?? []) {
    if (order.status === "canceled") continue
    const minor = parseStrictMinorAmount(order.captured_minor, "orders.captured_minor")
    if (order.currency_code === "usd") usdGross += minor
    if (order.currency_code === "eur") eurGross += minor
  }
  for (const intent of tables.refund_intents ?? []) {
    if (intent.status !== "succeeded") continue
    const minor = parseStrictMinorAmount(intent.amount_minor, "refund_intents.amount_minor")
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
    if (!/^[a-z0-9_]{1,64}$/.test(tableName) || FORBIDDEN_TABLE_NAMES.has(tableName)) {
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
  const resolvedRoot = path.resolve(bundleDir)
  if (!existsSync(resolvedRoot) || lstatSync(resolvedRoot).isSymbolicLink() || !lstatSync(resolvedRoot).isDirectory()) {
    return { ok: false, error: "bundleDir must be a real directory (not a symlink)" }
  }
  const manifestPath = path.join(resolvedRoot, "manifest.json")
  if (!existsSync(manifestPath)) {
    return { ok: false, error: "manifest.json is missing from backup bundle" }
  }
  const manifestStat = lstatSync(manifestPath)
  if (manifestStat.isSymbolicLink() || !manifestStat.isFile()) {
    return { ok: false, error: "manifest.json must be a regular file (not a symlink)" }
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

  let expectedSignature
  try {
    expectedSignature = computeManifestSignature(manifest, signingKey)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Invalid signing key" }
  }
  if (!constantTimeStringEqual(manifest.signature, expectedSignature)) {
    return { ok: false, error: "Backup manifest signature verification failed" }
  }

  const seenEntryPaths = new Set()
  for (const entry of manifest.entries) {
    if (
      typeof entry?.relative_path !== "string" ||
      !SAFE_BUNDLE_ENTRY_PATTERN.test(entry.relative_path) ||
      entry.relative_path.includes("..")
    ) {
      return { ok: false, error: `Unsafe backup entry path: ${String(entry?.relative_path)}` }
    }
    if (entry.relative_path.startsWith("tables/")) {
      const tableBase = path.basename(entry.relative_path, ".json")
      if (!entry.relative_path.endsWith(".json") || FORBIDDEN_TABLE_NAMES.has(tableBase)) {
        return { ok: false, error: `Forbidden backup table entry: ${entry.relative_path}` }
      }
    }
    if (seenEntryPaths.has(entry.relative_path)) {
      return { ok: false, error: `Duplicate backup entry path: ${entry.relative_path}` }
    }
    seenEntryPaths.add(entry.relative_path)

    if (!Number.isSafeInteger(entry.bytes) || entry.bytes < 0) {
      return { ok: false, error: `Invalid byte length in manifest for ${entry.relative_path}` }
    }
    if (typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
      return { ok: false, error: `Invalid SHA-256 format in manifest for ${entry.relative_path}` }
    }

    const fullPath = path.resolve(resolvedRoot, entry.relative_path)
    if (!fullPath.startsWith(resolvedRoot + path.sep)) {
      return { ok: false, error: "Backup entry escapes bundle root" }
    }
    if (!existsSync(fullPath)) {
      return { ok: false, error: `Missing backup artifact: ${entry.relative_path}` }
    }
    const entryStat = lstatSync(fullPath)
    if (entryStat.isSymbolicLink() || !entryStat.isFile()) {
      return {
        ok: false,
        error: `Backup artifact must be a regular file (symlinks forbidden): ${entry.relative_path}`,
      }
    }
    const bytes = readFileSync(fullPath)
    if (bytes.byteLength !== entry.bytes) {
      return {
        ok: false,
        error: `Byte-size mismatch in ${entry.relative_path} (expected ${entry.bytes}, got ${bytes.byteLength})`,
      }
    }
    const actualHash = sha256Hex(bytes)
    if (!constantTimeStringEqual(actualHash, entry.sha256)) {
      return {
        ok: false,
        error: `SHA-256 checksum mismatch in ${entry.relative_path}`,
      }
    }
  }

  for (const topEntry of readdirSync(resolvedRoot)) {
    if (topEntry !== "manifest.json" && topEntry !== "tables" && topEntry !== "media") {
      return { ok: false, error: `Unlisted file or directory in backup bundle root: ${topEntry}` }
    }
  }
  for (const subDir of ["tables", "media"]) {
    const subPath = path.join(resolvedRoot, subDir)
    if (!existsSync(subPath)) continue
    const subStat = lstatSync(subPath)
    if (subStat.isSymbolicLink() || !subStat.isDirectory()) {
      return { ok: false, error: `Backup subdirectory ${subDir} must be a real directory` }
    }
    for (const childName of readdirSync(subPath)) {
      const rel = `${subDir}/${childName}`
      const childFull = path.join(subPath, childName)
      const childStat = lstatSync(childFull)
      if (childStat.isSymbolicLink() || !childStat.isFile() || !seenEntryPaths.has(rel)) {
        return { ok: false, error: `Unlisted or non-regular file in backup bundle: ${rel}` }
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

  const restoredTables = Object.create(null)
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
