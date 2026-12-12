import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const backendDir = new URL("../../maikede-backend/apps/backend/", import.meta.url)
const requireBackend = createRequire(new URL("package.json", backendDir))
const tsBackend = requireBackend("typescript")
const moduleCache = new Map()

function loadBackendModule(url) {
  const filename = fileURLToPath(url)
  if (moduleCache.has(filename)) return moduleCache.get(filename).exports
  const mod = { exports: {} }
  moduleCache.set(filename, mod)
  const { outputText } = tsBackend.transpileModule(readFileSync(url, "utf8"), {
    fileName: filename,
    compilerOptions: {
      experimentalDecorators: true,
      module: tsBackend.ModuleKind.CommonJS,
      target: tsBackend.ScriptTarget.ES2022,
    },
  })
  const resolveDep = (specifier) => {
    if (!specifier.startsWith(".")) return createRequire(url)(specifier)
    const candidate = new URL(specifier.endsWith(".ts") ? specifier : `${specifier}.ts`, url)
    return existsSync(candidate)
      ? loadBackendModule(candidate)
      : loadBackendModule(new URL(`${specifier}/index.ts`, url))
  }
  new Function("module", "exports", "require", outputText)(mod, mod.exports, resolveDep)
  return mod.exports
}

const salesReportMod = loadBackendModule(new URL("src/lib/sales-report.ts", backendDir))
const operatorRolesMod = loadBackendModule(new URL("src/lib/operator-roles.ts", backendDir))
const middlewaresMod = loadBackendModule(new URL("src/api/middlewares.ts", backendDir))
const salesReportRoute = loadBackendModule(new URL("src/api/admin/reports/sales/route.ts", backendDir))
const merchantOverviewRoute = loadBackendModule(
  new URL("src/api/admin/merchant-workspace/overview/route.ts", backendDir)
)
const submitAuditRoute = loadBackendModule(
  new URL("src/api/admin/merchant-workspace/products/[id]/submit-audit/route.ts", backendDir)
)
const platformAuditsDecisionRoute = loadBackendModule(
  new URL("src/api/admin/platform/product-audits/[id]/route.ts", backendDir)
)
const { ContainerRegistrationKeys, MedusaError, Modules } = requireBackend("@medusajs/framework/utils")
const { AFTER_SALES_MODULE } = loadBackendModule(new URL("src/modules/after-sales/index.ts", backendDir))
const { INQUIRY_MODULE } = loadBackendModule(new URL("src/modules/inquiry/index.ts", backendDir))
const { REFUND_SAFETY_MODULE } = loadBackendModule(new URL("src/modules/refund-safety/index.ts", backendDir))
const { REVIEW_MODULE } = loadBackendModule(new URL("src/modules/review/index.ts", backendDir))

const ROLE_ENV_KEYS = [
  "MERCHANT_OPERATOR_READ_IDS",
  "MERCHANT_OPERATOR_WRITE_IDS",
  "INQUIRY_OPERATOR_READ_IDS",
  "INQUIRY_OPERATOR_WRITE_IDS",
  "QUESTION_MODERATOR_READ_IDS",
  "QUESTION_MODERATOR_WRITE_IDS",
  "REFUND_OPERATOR_READ_IDS",
  "REFUND_OPERATOR_WRITE_IDS",
  "SALES_REPORT_READ_IDS",
  "PLATFORM_ADMIN_READ_IDS",
  "PLATFORM_ADMIN_WRITE_IDS",
  "SITE_OPS_OPERATOR_READ_IDS",
  "SITE_OPS_OPERATOR_WRITE_IDS",
  "MEMBER_OPERATOR_READ_IDS",
  "MEMBER_OPERATOR_WRITE_IDS",
  "MEMBER_OPERATOR_EXPORT_IDS",
]

async function withCleanRoleEnv(overrides, fn) {
  const backup = {}
  for (const key of ROLE_ENV_KEYS) {
    backup[key] = process.env[key]
    delete process.env[key]
  }
  for (const [k, v] of Object.entries(overrides)) {
    if (v !== undefined) process.env[k] = v
  }
  try {
    return await fn()
  } finally {
    for (const key of ROLE_ENV_KEYS) {
      if (backup[key] === undefined) delete process.env[key]
      else process.env[key] = backup[key]
    }
  }
}

function createMockRes() {
  const headers = {}
  let statusCode = 200
  let body = null
  return {
    headers,
    getStatus: () => statusCode,
    getBody: () => body,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v
    },
    status(code) {
      statusCode = code
      return this
    },
    json(payload) {
      body = payload
      return this
    },
  }
}

function runMiddleware(mw, req, res = createMockRes()) {
  return new Promise((resolve) => {
    Promise.resolve(mw(req, res, (err) => resolve(err ?? null))).catch(resolve)
  })
}

function collectAdminRouteFiles(dir) {
  const found = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      found.push(...collectAdminRouteFiles(full))
    } else if (entry.name === "route.ts") {
      found.push(full)
    }
  }
  return found
}

test("every custom /admin/** route and method plus native /admin/products* mutation/import paths are guarded in middlewares.ts", () => {
  const adminDir = fileURLToPath(new URL("src/api/admin", backendDir))
  const routeFiles = collectAdminRouteFiles(adminDir)
  assert.ok(routeFiles.length >= 28)

  const configuredRoutes = middlewaresMod.default.routes
  for (const file of routeFiles) {
    const rel = path
      .relative(fileURLToPath(new URL("src/api", backendDir)), path.dirname(file))
      .split(path.sep)
      .join("/")
    const expectedMatcher = `/${rel.replace(/\[([^\]]+)\]/g, ":$1")}`
    const src = readFileSync(file, "utf8")
    const exportedMethods = [
      ...src.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g),
    ].map((m) => m[1])
    assert.ok(exportedMethods.length > 0, `Expected exported HTTP method in ${expectedMatcher}`)

    for (const method of exportedMethods) {
      const matchingEntries = configuredRoutes.filter(
        (r) =>
          typeof r.matcher === "string" &&
          r.matcher === expectedMatcher &&
          Array.isArray(r.methods) &&
          r.methods.includes(method)
      )
      assert.ok(
        matchingEntries.length >= 1,
        `Missing explicit middleware matcher for ${method} ${expectedMatcher}`
      )
      for (const entry of matchingEntries) {
        assert.ok(
          Array.isArray(entry.middlewares) && entry.middlewares.length >= 2,
          `Expected auth + policy middlewares on ${method} ${expectedMatcher}`
        )
      }
    }
  }

  for (const requiredNative of [
    { matcher: "/admin/products", method: "POST" },
    { matcher: "/admin/products/:id", method: "POST" },
    { matcher: "/admin/products/:id", method: "DELETE" },
    { matcher: "/admin/products/batch", method: "POST" },
    { matcher: "/admin/products/import", method: "POST" },
    { matcher: "/admin/products/import/:transaction_id/confirm", method: "POST" },
    { matcher: "/admin/products/imports", method: "POST" },
    { matcher: "/admin/products/imports/:transaction_id/confirm", method: "POST" },
  ]) {
    const matched = configuredRoutes.some(
      (r) =>
        r.matcher === requiredNative.matcher &&
        Array.isArray(r.methods) &&
        r.methods.includes(requiredNative.method) &&
        Array.isArray(r.middlewares) &&
        r.middlewares.length >= 2
    )
    assert.equal(
      matched,
      true,
      `Missing native product governance guard for ${requiredNative.method} ${requiredNative.matcher}`
    )
  }
})

test("guardPlatformProductAuditMetadata blocks metadata:null wipes, unapproved direct/batch publishing, cross-merchant tampering, and spoofed actor contexts", async () => {
  await withCleanRoleEnv(
    {
      MERCHANT_OPERATOR_READ_IDS: "usr_merch_1",
      MERCHANT_OPERATOR_WRITE_IDS: "usr_merch_1",
      PLATFORM_ADMIN_READ_IDS: "usr_plat_1",
      PLATFORM_ADMIN_WRITE_IDS: "usr_plat_1",
    },
    async () => {
      const productsDb = new Map([
        [
          "prod_rejected",
          {
            id: "prod_rejected",
            metadata: {
              merchant_id: "merch_maikede_self",
              platform_audit_status: "rejected",
            },
          },
        ],
        [
          "prod_unsubmitted",
          {
            id: "prod_unsubmitted",
            metadata: {
              merchant_id: "merch_maikede_self",
            },
          },
        ],
        [
          "prod_pending",
          {
            id: "prod_pending",
            metadata: {
              merchant_id: "merch_maikede_self",
              platform_audit_status: "pending",
            },
          },
        ],
        [
          "prod_approved",
          {
            id: "prod_approved",
            metadata: {
              merchant_id: "merch_maikede_self",
              platform_audit_status: "approved",
            },
          },
        ],
        [
          "prod_partner",
          {
            id: "prod_partner",
            metadata: {
              merchant_id: "merch_partner_two",
              platform_audit_status: "approved",
            },
          },
        ],
      ])

      const mockScope = {
        resolve(key) {
          if (key === ContainerRegistrationKeys.QUERY) {
            return {
              graph: async ({ filters }) => {
                const ids = Array.isArray(filters?.id) ? filters.id : [filters?.id]
                return {
                  data: ids.map((id) => productsDb.get(id)).filter(Boolean),
                }
              },
            }
          }
          throw new Error(`Unexpected resolve key ${key}`)
        },
      }

      const merchAuth = {
        actor_type: "user",
        actor_id: "usr_merch_1",
        auth_identity_id: "auth_merch_1",
      }
      const platAuth = {
        actor_type: "user",
        actor_id: "usr_plat_1",
        auth_identity_id: "auth_plat_1",
      }

      const wipeNullErr = await runMiddleware(middlewaresMod.guardPlatformProductAuditMetadata, {
        method: "POST",
        auth_context: merchAuth,
        params: { id: "prod_rejected" },
        body: { metadata: null },
        scope: mockScope,
      })
      assert.ok(wipeNullErr instanceof MedusaError)
      assert.equal(wipeNullErr.type, MedusaError.Types.FORBIDDEN)

      const batchWipeNullErr = await runMiddleware(
        middlewaresMod.guardPlatformProductAuditMetadata,
        {
          method: "POST",
          auth_context: merchAuth,
          body: { update: [{ id: "prod_rejected", metadata: null }] },
          scope: mockScope,
        }
      )
      assert.ok(batchWipeNullErr instanceof MedusaError)
      assert.equal(batchWipeNullErr.type, MedusaError.Types.FORBIDDEN)

      const arrayMetaErr = await runMiddleware(middlewaresMod.guardPlatformProductAuditMetadata, {
        method: "POST",
        auth_context: platAuth,
        params: { id: "prod_rejected" },
        body: { metadata: ["not-an-object"] },
        scope: mockScope,
      })
      assert.ok(arrayMetaErr instanceof MedusaError)
      assert.equal(arrayMetaErr.type, MedusaError.Types.FORBIDDEN)

      const nullMerchantIdErr = await runMiddleware(
        middlewaresMod.guardPlatformProductAuditMetadata,
        {
          method: "POST",
          auth_context: merchAuth,
          params: { id: "prod_approved" },
          body: { metadata: { merchant_id: null } },
          scope: mockScope,
        }
      )
      assert.ok(nullMerchantIdErr instanceof MedusaError)
      assert.equal(nullMerchantIdErr.type, MedusaError.Types.FORBIDDEN)

      const directCreatePublishedErr = await runMiddleware(
        middlewaresMod.guardPlatformProductAuditMetadata,
        {
          method: "POST",
          auth_context: merchAuth,
          body: { title: "Bypass Draft", status: "published" },
          scope: mockScope,
        }
      )
      assert.ok(directCreatePublishedErr instanceof MedusaError)
      assert.equal(directCreatePublishedErr.type, MedusaError.Types.FORBIDDEN)

      const batchCreatePublishedErr = await runMiddleware(
        middlewaresMod.guardPlatformProductAuditMetadata,
        {
          method: "POST",
          auth_context: merchAuth,
          body: { create: [{ title: "Batch Bypass", status: "published" }] },
          scope: mockScope,
        }
      )
      assert.ok(batchCreatePublishedErr instanceof MedusaError)
      assert.equal(batchCreatePublishedErr.type, MedusaError.Types.FORBIDDEN)

      const publishUnsubmittedErr = await runMiddleware(
        middlewaresMod.guardPlatformProductAuditMetadata,
        {
          method: "POST",
          auth_context: merchAuth,
          params: { id: "prod_unsubmitted" },
          body: { status: "published" },
          scope: mockScope,
        }
      )
      assert.ok(publishUnsubmittedErr instanceof MedusaError)
      assert.equal(publishUnsubmittedErr.type, MedusaError.Types.FORBIDDEN)

      const publishApprovedOk = await runMiddleware(
        middlewaresMod.guardPlatformProductAuditMetadata,
        {
          method: "POST",
          auth_context: merchAuth,
          params: { id: "prod_approved" },
          body: { status: "published" },
          scope: mockScope,
        }
      )
      assert.equal(publishApprovedOk, null)

      const crossMerchantEditErr = await runMiddleware(
        middlewaresMod.guardPlatformProductAuditMetadata,
        {
          method: "POST",
          auth_context: merchAuth,
          params: { id: "prod_partner" },
          body: { title: "Hijack Partner Title", metadata: { merchant_id: "merch_maikede_self" } },
          scope: mockScope,
        }
      )
      assert.ok(crossMerchantEditErr instanceof MedusaError)
      assert.equal(crossMerchantEditErr.type, MedusaError.Types.FORBIDDEN)

      const deletePendingErr = await runMiddleware(
        middlewaresMod.guardPlatformProductAuditMetadata,
        {
          method: "DELETE",
          auth_context: merchAuth,
          params: { id: "prod_pending" },
          body: {},
          scope: mockScope,
        }
      )
      assert.ok(deletePendingErr instanceof MedusaError)
      assert.equal(deletePendingErr.type, MedusaError.Types.FORBIDDEN)

      const deletePartnerBatchErr = await runMiddleware(
        middlewaresMod.guardPlatformProductAuditMetadata,
        {
          method: "POST",
          auth_context: merchAuth,
          body: { delete: ["prod_partner"] },
          scope: mockScope,
        }
      )
      assert.ok(deletePartnerBatchErr instanceof MedusaError)
      assert.equal(deletePartnerBatchErr.type, MedusaError.Types.FORBIDDEN)

      for (const badAuth of [
        { actor_type: "user", actor_id: " usr_plat_1 ", auth_identity_id: "auth_1" },
        { actor_type: "user", actor_id: "usr_a,usr_plat_1", auth_identity_id: "auth_1" },
        { actor_type: "user", actor_id: "usr_plat_1", auth_identity_id: "   " },
        { actor_type: "customer", actor_id: "usr_plat_1", auth_identity_id: "auth_1" },
      ]) {
        assert.throws(
          () => operatorRolesMod.requireSignedInAdminActor({ auth_context: badAuth }, "Test"),
          (err) => err instanceof MedusaError && err.type === MedusaError.Types.UNAUTHORIZED
        )
        const spoofedPlatErr = await runMiddleware(
          middlewaresMod.guardPlatformProductAuditMetadata,
          {
            method: "POST",
            auth_context: badAuth,
            params: { id: "prod_rejected" },
            body: { metadata: { platform_audit_status: "approved" } },
            scope: mockScope,
          }
        )
        assert.ok(spoofedPlatErr instanceof MedusaError)
        assert.equal(spoofedPlatErr.type, MedusaError.Types.FORBIDDEN)
      }

      const legitPlatOk = await runMiddleware(middlewaresMod.guardPlatformProductAuditMetadata, {
        method: "POST",
        auth_context: platAuth,
        body: { title: "Platform Direct Publish", status: "published" },
        scope: mockScope,
      })
      assert.equal(legitPlatOk, null)
    }
  )
})

test("compileSalesReport prevents metadata merchant spoofing, isolates multi-merchant split orders, and conserves multi-payment + after-sales refunds", () => {
  const productsById = new Map([
    ["prod_self", { id: "prod_self", metadata: { merchant_id: "merch_maikede_self" } }],
    ["prod_alpha", { id: "prod_alpha", metadata: { merchant_id: "merch_alpha_partner" } }],
    ["prod_zeta", { id: "prod_zeta", metadata: { merchant_id: "merch_zeta_partner" } }],
  ])

  const orders = [
    {
      id: "order_spoofed_meta",
      status: "completed",
      created_at: "2026-12-06T12:00:00Z",
      currency_code: "usd",
      metadata: { merchant_id: "merch_maikede_self" },
      items: [{ id: "li_spoof_1", product_id: "prod_zeta", quantity: 1 }],
      payment_collections: [
        {
          payments: [
            {
              id: "pay_spoof",
              captures: [{ id: "cap_spoof", raw_amount: { value: "75.00" } }],
            },
          ],
        },
      ],
    },
    {
      id: "order_mixed_split",
      status: "completed",
      created_at: "2026-12-06T13:00:00Z",
      currency_code: "usd",
      items: [
        { id: "li_mix_1", product_id: "prod_alpha", quantity: 1 },
        { id: "li_mix_2", product_id: "prod_self", quantity: 1 },
      ],
      payment_collections: [
        {
          payments: [
            {
              id: "pay_mix",
              captures: [{ id: "cap_mix", raw_amount: { value: "100.00" } }],
            },
          ],
        },
      ],
    },
    {
      id: "order_multi_pay_refunds",
      status: "completed",
      created_at: "2026-12-06T14:00:00Z",
      currency_code: "usd",
      items: [{ id: "li_self_1", product_id: "prod_self", quantity: 3 }],
      payment_collections: [
        {
          payments: [
            {
              id: "pay_mp_1",
              captures: [{ id: "cap_mp_1", raw_amount: { value: "60.00" } }],
              refunds: [{ id: "ref_mp_1", status: "succeeded", raw_amount: { value: "10.00" } }],
            },
            {
              id: "pay_mp_2",
              captures: [{ id: "cap_mp_2", raw_amount: { value: "40.00" } }],
              refunds: [{ id: "ref_mp_2", status: "succeeded", raw_amount: { value: "15.00" } }],
            },
          ],
        },
      ],
    },
  ]

  const refundIntents = [
    {
      id: "rfi_mp_1_settled",
      payment_id: "pay_mp_1",
      currency_code: "usd",
      status: "succeeded",
      amount_minor: "1000",
    },
    {
      id: "rfi_mp_1_prepared_unsettled",
      payment_id: "pay_mp_1",
      currency_code: "usd",
      status: "prepared",
      amount_minor: "2500",
    },
  ]

  const afterSales = [
    {
      id: "asr_linked_10",
      order_id: "order_multi_pay_refunds",
      currency_code: "usd",
      status: "completed",
      requested_amount_minor: "1000",
      refund_intent_id: "rfi_mp_1_settled",
    },
    {
      id: "asr_unlinked_35",
      order_id: "order_multi_pay_refunds",
      currency_code: "usd",
      status: "completed",
      requested_amount_minor: "3500",
      refund_intent_id: null,
    },
    {
      id: "asr_bad_prepared_link",
      order_id: "order_multi_pay_refunds",
      currency_code: "usd",
      status: "completed",
      requested_amount_minor: "2500",
      refund_intent_id: "rfi_mp_1_prepared_unsettled",
    },
  ]

  const selfParsed = salesReportMod.parseSalesReportQuery({
    from: "2026-12-01",
    to: "2026-12-10",
    merchant_id: "merch_maikede_self",
  })
  assert.equal(selfParsed.ok, true)

  const selfReport = salesReportMod.compileSalesReport({
    orders,
    refundIntents,
    afterSales,
    productsById,
    query: selfParsed.value,
  })
  assert.equal(selfReport.ledgers.usd.order_count, 1)
  assert.equal(selfReport.ledgers.usd.gross_captured_minor, "10000")
  assert.equal(selfReport.ledgers.usd.refunded_minor, "4500")
  assert.equal(selfReport.ledgers.usd.net_sales_minor, "5500")
  assert.equal(
    selfReport.anomalies.some((a) => a.order_id === "order_spoofed_meta"),
    false
  )
  assert.equal(
    selfReport.anomalies.some(
      (a) => a.order_id === "order_mixed_split" && a.kind === "multi_merchant_order_split"
    ),
    true
  )
  assert.equal(
    selfReport.anomalies.some(
      (a) =>
        a.order_id === "order_multi_pay_refunds" &&
        a.kind === "after_sales_unmatched_refund_intent"
    ),
    true
  )

  const zetaParsed = salesReportMod.parseSalesReportQuery({
    from: "2026-12-01",
    to: "2026-12-10",
    merchant_id: "merch_zeta_partner",
  })
  const zetaReport = salesReportMod.compileSalesReport({
    orders,
    refundIntents,
    afterSales,
    productsById,
    query: zetaParsed.value,
  })
  assert.equal(zetaReport.ledgers.usd.order_count, 1)
  assert.equal(zetaReport.ledgers.usd.gross_captured_minor, "7500")
  assert.equal(
    zetaReport.anomalies.some((a) => a.order_id === "order_mixed_split"),
    false
  )
  assert.equal(
    zetaReport.anomalies.some(
      (a) =>
        a.order_id === "order_spoofed_meta" && a.kind === "order_merchant_metadata_mismatch"
    ),
    true
  )

  const platParsed = salesReportMod.parseSalesReportQuery({
    from: "2026-12-01",
    to: "2026-12-10",
  })
  const platReport = salesReportMod.compileSalesReport({
    orders,
    refundIntents,
    afterSales,
    productsById,
    query: platParsed.value,
  })
  assert.equal(platReport.ledgers.usd.order_count, 3)
  assert.equal(platReport.ledgers.usd.gross_captured_minor, "27500")
  assert.equal(platReport.ledgers.usd.refunded_minor, "4500")
})

test("parseReportMajorDecimalToMinor and date/timezone helpers handle BigNumber objects, unnamed captures, sub-cent rejections, ISO week boundaries, and UTC offset limits", () => {
  class FakeBigNumber {
    constructor(v) {
      this.value = v
      this.precision = 20
    }
  }

  assert.equal(salesReportMod.parseReportMajorDecimalToMinor({ value: "12.34", precision: 20 }), 1234n)
  assert.equal(salesReportMod.parseReportMajorDecimalToMinor(new FakeBigNumber("45.670000")), 4567n)
  assert.equal(salesReportMod.parseReportMajorDecimalToMinor("19.990000"), 1999n)
  assert.equal(salesReportMod.parseReportMajorDecimalToMinor("19.995"), 0n)
  assert.equal(salesReportMod.parseReportMajorDecimalToMinor("19.990001"), 0n)
  assert.equal(salesReportMod.parseReportMajorDecimalToMinor("-10.00"), 0n)
  assert.equal(salesReportMod.parseReportMajorDecimalToMinor(Number.NaN), 0n)
  assert.equal(salesReportMod.parseReportMajorDecimalToMinor(Number.POSITIVE_INFINITY), 0n)

  assert.equal(salesReportMod.parseStrictIsoTimestampMs("2026-12-12T00:00:00+14:00") !== null, true)
  assert.equal(salesReportMod.parseStrictIsoTimestampMs("2026-12-12T00:00:00+14:01"), null)
  assert.equal(salesReportMod.parseStrictIsoTimestampMs("2026-12-12T00:00:00+23:59"), null)
  assert.equal(salesReportMod.parseStrictIsoTimestampMs("2026-12-12T00:00:00+24:00"), null)
  assert.equal(salesReportMod.parseStrictIsoTimestampMs("2026-12-12T00:00:00-00:00"), null)
  assert.equal(salesReportMod.parseStrictDateOnly("2100-02-29"), null)
  assert.equal(salesReportMod.parseStrictDateOnly("2024-02-29")?.date, "2024-02-29")

  assert.equal(salesReportMod.computeBucketKeyFromLocalDate("2026-12-31", "week"), "2026-12-28")
  assert.equal(salesReportMod.computeBucketKeyFromLocalDate("2027-01-01", "week"), "2026-12-28")
  assert.equal(salesReportMod.computeBucketKeyFromLocalDate("2027-01-03", "week"), "2026-12-28")
  assert.equal(salesReportMod.computeBucketKeyFromLocalDate("2027-01-04", "week"), "2027-01-04")

  const epochNyLocal = salesReportMod.formatLocalDateInTimezone(
    Date.UTC(1970, 0, 1, 1, 0, 0),
    "America/New_York"
  )
  assert.equal(epochNyLocal, "1969-12-31")
  assert.equal(salesReportMod.computeBucketKeyFromLocalDate(epochNyLocal, "week"), "1969-12-29")

  const centuryShanghaiLocal = salesReportMod.formatLocalDateInTimezone(
    Date.UTC(2100, 11, 31, 23, 0, 0),
    "Asia/Shanghai"
  )
  assert.equal(centuryShanghaiLocal, "2101-01-01")
  assert.equal(
    salesReportMod.computeBucketKeyFromLocalDate(centuryShanghaiLocal, "week"),
    "2100-12-27"
  )

  const parsed = salesReportMod.parseSalesReportQuery({ granularity: "week", timezone: "UTC" })
  const report = salesReportMod.compileSalesReport({
    query: parsed.value,
    orders: [
      {
        id: "order_unnamed_caps",
        status: "completed",
        created_at: "2026-12-31T23:30:00Z",
        currency_code: "eur",
        payment_collections: [
          {
            payments: [
              {
                id: "pay_unnamed",
                captures: [
                  { amount: new FakeBigNumber("10.25") },
                  { amount: { value: "20.75" } },
                  { raw_amount: { value: "0.005" } },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  assert.equal(report.ledgers.eur.gross_captured_minor, "3100")
  assert.equal(report.ledgers.eur.buckets[0].bucket_key, "2026-12-28")
  assert.equal(
    report.anomalies.some(
      (a) => a.order_id === "order_unnamed_caps" && a.kind === "invalid_capture_amount"
    ),
    true
  )
})

test("sales report route paginates beyond 1000 refund intents and merchant overview counts multi-merchant awaiting-fulfillment orders", async () => {
  await withCleanRoleEnv(
    {
      PLATFORM_ADMIN_READ_IDS: "usr_plat_1",
      MERCHANT_OPERATOR_READ_IDS: "usr_merch_1",
    },
    async () => {
      const allIntents = Array.from({ length: 1205 }, (_, i) => ({
        id: `rfi_${String(i).padStart(6, "0")}`,
        payment_id: "pay_big_1",
        currency_code: "usd",
        status: "succeeded",
        amount_minor: "1",
      }))

      const reportScope = {
        resolve(key) {
          if (key === ContainerRegistrationKeys.QUERY) {
            return {
              graph: async ({ entity }) => {
                if (entity === "order") {
                  return {
                    data: [
                      {
                        id: "order_big_1",
                        status: "completed",
                        created_at: "2026-12-08T10:00:00Z",
                        currency_code: "usd",
                        payment_collections: [
                          {
                            payments: [
                              {
                                id: "pay_big_1",
                                captures: [{ id: "cap_big_1", raw_amount: { value: "50.00" } }],
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  }
                }
                return { data: [] }
              },
            }
          }
          if (key === REFUND_SAFETY_MODULE) {
            return {
              listRefundIntents: async (_filters, { take, skip }) =>
                allIntents.slice(skip, skip + take),
            }
          }
          if (key === AFTER_SALES_MODULE) {
            return { listAfterSalesRequests: async () => [] }
          }
          throw new Error(`Unexpected key ${key}`)
        },
      }

      const res = createMockRes()
      await salesReportRoute.GET(
        {
          auth_context: {
            actor_type: "user",
            actor_id: "usr_plat_1",
            auth_identity_id: "auth_p1",
          },
          query: {},
          scope: reportScope,
        },
        res
      )
      assert.equal(res.getBody().report.ledgers.usd.gross_captured_minor, "5000")
      assert.equal(res.getBody().report.ledgers.usd.refunded_minor, "1205")
      assert.equal(res.getBody().report.ledgers.usd.net_sales_minor, "3795")

      const overviewScope = {
        resolve(key) {
          if (key === ContainerRegistrationKeys.QUERY) {
            return {
              graph: async ({ entity }) => {
                if (entity === "product") {
                  return {
                    data: [
                      { id: "prod_alpha", metadata: { merchant_id: "merch_alpha_first" } },
                      { id: "prod_self", metadata: { merchant_id: "merch_maikede_self" } },
                    ],
                  }
                }
                if (entity === "order") {
                  return {
                    data: [
                      {
                        id: "order_split_awaiting",
                        status: "pending",
                        items: [
                          { id: "li_a", product_id: "prod_alpha", quantity: 1 },
                          { id: "li_s", product_id: "prod_self", quantity: 1 },
                        ],
                        fulfillments: [],
                        payment_collections: [
                          {
                            payments: [{ captures: [{ raw_amount: { value: "30.00" } }] }],
                          },
                        ],
                      },
                    ],
                  }
                }
                return { data: [] }
              },
            }
          }
          if (key === INQUIRY_MODULE) return { listAndCountInquiries: async () => [[], 0] }
          if (key === REVIEW_MODULE) return { listAndCountProductQuestions: async () => [[], 0] }
          if (key === AFTER_SALES_MODULE) {
            return { listAndCountAfterSalesRequests: async () => [[], 0] }
          }
          throw new Error(`Unexpected key ${key}`)
        },
      }

      const ovRes = createMockRes()
      await merchantOverviewRoute.GET({ query: {}, scope: overviewScope }, ovRes)
      assert.equal(ovRes.getBody().queues.awaiting_fulfillment_orders_count, 1)
    }
  )
})

test("submit-audit and platform decision serialize concurrently, preserve approved status, scrub stale rejection fields on resubmit, and enforce >=3 char rejection notes", async () => {
  await withCleanRoleEnv(
    {
      MERCHANT_OPERATOR_WRITE_IDS: "usr_merch_1",
      PLATFORM_ADMIN_WRITE_IDS: "usr_plat_1",
    },
    async () => {
      assert.equal(
        platformAuditsDecisionRoute.validatePlatformAuditDecisionBody({
          action: "reject",
          note: "no",
        }).ok,
        false
      )

      let storedProduct = {
        id: "prod_race_1",
        handle: "race-product",
        title: "Race Product",
        status: "draft",
        categories: [],
        metadata: {},
      }

      const scope = {
        resolve(key) {
          if (key === ContainerRegistrationKeys.QUERY) {
            return {
              graph: async ({ entity }) => {
                if (entity === "product") return { data: [storedProduct] }
                return { data: [] }
              },
            }
          }
          if (key === Modules.PRODUCT) {
            return {
              updateProducts: async (_id, patch) => {
                await new Promise((r) => setTimeout(r, 15))
                storedProduct = {
                  ...storedProduct,
                  ...(patch.status ? { status: patch.status } : {}),
                  ...(patch.metadata ? { metadata: patch.metadata } : {}),
                }
                return storedProduct
              },
            }
          }
          throw new Error(`Unexpected key ${key}`)
        },
      }

      await assert.rejects(
        () =>
          submitAuditRoute.POST(
            {
              auth_context: {
                actor_type: "user",
                actor_id: "usr_merch_1",
                auth_identity_id: "auth_m1",
              },
              params: { id: "prod_race_1" },
              body: { platform_audit_status: "approved" },
              scope,
            },
            createMockRes()
          ),
        /does not accept body parameters/
      )

      const rejectRes = createMockRes()
      await platformAuditsDecisionRoute.POST(
        {
          auth_context: {
            actor_type: "user",
            actor_id: "usr_plat_1",
            auth_identity_id: "auth_p1",
          },
          params: { id: "prod_race_1" },
          body: { action: "reject", note: "Missing stitch stress report", publish: false },
          scope,
        },
        rejectRes
      )
      assert.equal(storedProduct.metadata.platform_audit_status, "rejected")
      assert.equal(storedProduct.metadata.platform_audit_note, "Missing stitch stress report")

      const resubmitRes = createMockRes()
      await submitAuditRoute.POST(
        {
          auth_context: {
            actor_type: "user",
            actor_id: "usr_merch_1",
            auth_identity_id: "auth_m1",
          },
          params: { id: "prod_race_1" },
          scope,
        },
        resubmitRes
      )
      assert.equal(storedProduct.metadata.platform_audit_status, "pending")
      assert.equal(storedProduct.metadata.platform_audit_note, undefined)
      assert.equal(storedProduct.metadata.platform_audited_by, undefined)

      const approveRes = createMockRes()
      const duplicateSubmitRes = createMockRes()
      await Promise.all([
        platformAuditsDecisionRoute.POST(
          {
            auth_context: {
              actor_type: "user",
              actor_id: "usr_plat_1",
              auth_identity_id: "auth_p1",
            },
            params: { id: "prod_race_1" },
            body: { action: "approve", note: "Verified updated test report", publish: true },
            scope,
          },
          approveRes
        ),
        submitAuditRoute.POST(
          {
            auth_context: {
              actor_type: "user",
              actor_id: "usr_merch_1",
              auth_identity_id: "auth_m1",
            },
            params: { id: "prod_race_1" },
            scope,
          },
          duplicateSubmitRes
        ),
      ])

      assert.equal(storedProduct.metadata.platform_audit_status, "approved")
      assert.equal(storedProduct.status, "published")
      assert.equal(duplicateSubmitRes.getBody().already_approved, true)
    }
  )
})
