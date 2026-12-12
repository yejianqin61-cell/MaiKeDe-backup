import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const backendRoot = path.join(root, "maikede-backend/apps/backend")
const backendRequire = createRequire(path.join(backendRoot, "package.json"))
const ts = backendRequire("typescript")

const moduleCache = new Map()

function loadBackendTs(relPath) {
  const fullPath = path.resolve(backendRoot, relPath)
  if (moduleCache.has(fullPath)) {
    return moduleCache.get(fullPath)
  }
  const source = readFileSync(fullPath, "utf8")
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  })
  const mod = { exports: {} }
  moduleCache.set(fullPath, mod.exports)
  const localRequire = createRequire(pathToFileURL(fullPath).href)
  const customRequire = (specifier) => {
    if (specifier.startsWith(".")) {
      const candidateBase = path.resolve(path.dirname(fullPath), specifier)
      for (const candidate of [
        `${candidateBase}.ts`,
        path.join(candidateBase, "index.ts"),
        candidateBase,
      ]) {
        try {
          if (candidate.endsWith(".ts")) {
            return loadBackendTs(path.relative(backendRoot, candidate))
          }
        } catch {
          continue
        }
      }
    }
    return localRequire(specifier)
  }
  const fn = new Function(
    "exports",
    "require",
    "module",
    "__filename",
    "__dirname",
    transpiled.outputText
  )
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath))
  moduleCache.set(fullPath, mod.exports)
  return mod.exports
}

function createMockRes() {
  const headers = new Map()
  let statusCode = 200
  let payload = null
  return {
    get statusCode() {
      return statusCode
    },
    get body() {
      return payload
    },
    headers,
    setHeader(k, v) {
      headers.set(String(k).toLowerCase(), String(v))
    },
    status(code) {
      statusCode = code
      return this
    },
    json(data) {
      payload = data
      return this
    },
  }
}

export async function runConcurrencyAndScaleStress() {
  const startedAt = performance.now()
  const scenarios = []

  const couponRedeemRoute = loadBackendTs("src/api/store/coupons/redeem/route.ts")
  const afterSalesStoreRoute = loadBackendTs("src/api/store/orders/[id]/after-sales/route.ts")
  const unpaidTimeoutLib = loadBackendTs("src/lib/unpaid-order-timeout.ts")
  const submitAuditRoute = loadBackendTs(
    "src/api/admin/merchant-workspace/products/[id]/submit-audit/route.ts"
  )
  const decideAuditRoute = loadBackendTs("src/api/admin/platform/product-audits/[id]/route.ts")
  const salesReportLib = loadBackendTs("src/lib/sales-report.ts")

  {
    const t0 = performance.now()
    const couponRow = {
      id: "cpn_flash_15",
      code: "FLASH15",
      kind: "threshold_fixed",
      currency_code: "usd",
      min_subtotal_minor: 5000,
      value_minor: 1500,
      percentage_bps: 0,
      max_discount_minor: null,
      total_limit: 15,
      redeemed_count: 0,
      starts_at: null,
      ends_at: null,
      is_active: true,
    }
    const redemptions = []
    let injectedWriteFailures = 0

    const mockScope = {
      resolve(key) {
        if (key === "member_marketing") {
          return {
            listCouponRules: async ({ code }) => (code === "FLASH15" ? [{ ...couponRow }] : []),
            listCouponRedemptions: async (filter) => {
              return redemptions.filter((r) => {
                if (filter.customer_id && r.customer_id !== filter.customer_id) return false
                if (filter.business_key && r.business_key !== filter.business_key) return false
                if (filter.coupon_id && r.coupon_id !== filter.coupon_id) return false
                return true
              })
            },
            updateCouponRules: async ({ id, redeemed_count }) => {
              await new Promise((r) => setTimeout(r, 1))
              if (id === couponRow.id) {
                couponRow.redeemed_count = redeemed_count
              }
              return couponRow
            },
            createCouponRedemptions: async (data) => {
              await new Promise((r) => setTimeout(r, 1))
              if (data.customer_id.endsWith("_failwrite")) {
                injectedWriteFailures += 1
                throw new Error("Simulated transient PostgreSQL write error")
              }
              const created = { id: `crd_${redemptions.length + 1}`, ...data }
              redemptions.push(created)
              return created
            },
          }
        }
        if (key === "query") {
          return {
            graph: async ({ entity, filters }) => {
              if (entity === "customer") {
                return { data: [{ id: filters.id, metadata: {} }] }
              }
              if (entity === "order") {
                return { data: [] }
              }
              return { data: [] }
            },
          }
        }
        throw new Error(`Unexpected resolve key ${key}`)
      },
    }

    const tasks = []
    const sharedRetryKey = randomUUID()
    for (let i = 0; i < 80; i++) {
      const isRetry = i < 6
      const isFailWrite = i >= 6 && i < 11
      const customerId = isRetry
        ? "cus_retry_hero"
        : isFailWrite
          ? `cus_${i}_failwrite`
          : `cus_racer_${i % 35}`
      const businessKey = isRetry ? sharedRetryKey : randomUUID()

      tasks.push(
        (async () => {
          const req = {
            customer_id: customerId,
            auth_context: { actor_type: "customer", actor_id: customerId },
            headers: {},
            scope: mockScope,
            body: {
              code: "flash15",
              business_key: businessKey,
              currency_code: "usd",
              applied_coupon_count: 0,
              lines: [
                { line_item_id: "li_1", unit_price_minor: 4000, quantity: 1 },
                { line_item_id: "li_2", unit_price_minor: 3000, quantity: 1 },
              ],
            },
          }
          const res = createMockRes()
          try {
            await couponRedeemRoute.POST(req, res)
            return { ok: true, status: res.statusCode, body: res.body, customerId }
          } catch (err) {
            return { ok: false, error: err.message, customerId }
          }
        })()
      )
    }

    const outcomes = await Promise.all(tasks)
    const retrySuccesses = outcomes.slice(0, 6).filter((o) => o.ok)

    assert.equal(couponRow.redeemed_count, 15)
    assert.equal(redemptions.length, 15)
    assert.equal(injectedWriteFailures, 5)
    assert.equal(retrySuccesses.length, 6)
    const distinctRetryIds = new Set(retrySuccesses.map((o) => o.body.redemption.id))
    assert.equal(distinctRetryIds.size, 1)

    const countsPerCustomer = new Map()
    for (const row of redemptions) {
      countsPerCustomer.set(row.customer_id, (countsPerCustomer.get(row.customer_id) ?? 0) + 1)
    }
    for (const [, count] of countsPerCustomer) {
      assert.equal(count, 1)
    }

    scenarios.push({
      name: "coupon_80_way_redemption_and_rollback_conservation",
      concurrency: 80,
      passed: true,
      durationMs: Math.round(performance.now() - t0),
      invariants: {
        max_budget: 15,
        final_redeemed_count: couponRow.redeemed_count,
        persisted_redemptions: redemptions.length,
        injected_write_failures_rolled_back: injectedWriteFailures,
      },
    })
  }

  {
    const t0 = performance.now()
    const persistedAfterSales = []
    const orderRecord = {
      id: "order_stress_200",
      customer_id: "cus_stress_buyer",
      status: "completed",
      canceled_at: null,
      currency_code: "usd",
      items: [{ id: "item_umb_5", quantity: 5, variant: { inventory_items: [{ inventory_item_id: "inv_1" }] } }],
      fulfillments: [{ location_id: "sloc_1", canceled_at: null, items: [{ line_item_id: "item_umb_5" }] }],
      payment_collections: [
        {
          payments: [
            {
              id: "pay_200",
              canceled_at: null,
              captures: [{ id: "cap_200", raw_amount: { value: "200.00" } }],
              refunds: [],
            },
          ],
        },
      ],
    }

    const mockScope = {
      resolve(key) {
        if (key === "query") {
          return {
            graph: async () => ({ data: [orderRecord] }),
          }
        }
        if (key === "after_sales") {
          return {
            listAfterSalesRequests: async () => [...persistedAfterSales],
            createAfterSalesRequests: async (payload) => {
              await new Promise((r) => setTimeout(r, 1))
              const row = {
                id: `asr_${persistedAfterSales.length + 1}`,
                ...payload,
              }
              persistedAfterSales.push(row)
              return row
            },
          }
        }
        throw new Error(`Unexpected key ${key}`)
      },
    }

    let fastFailConflicts = 0
    let ceilingRejections = 0
    for (let wave = 0; wave < 10; wave++) {
      const waveTasks = []
      for (let i = 0; i < 12; i++) {
        waveTasks.push(
          (async () => {
            const req = {
              customer_id: "cus_stress_buyer",
              auth_context: { actor_type: "customer", actor_id: "cus_stress_buyer" },
              params: { id: "order_stress_200" },
              scope: mockScope,
              body: {
                business_key: randomUUID(),
                kind: "return_refund",
                reason_code: "damaged",
                reason_note: "Concurrency probe",
                requested_amount_minor: "4000",
                items: [{ line_item_id: "item_umb_5", quantity: 1 }],
              },
            }
            const res = createMockRes()
            try {
              await afterSalesStoreRoute.POST(req, res)
              return { ok: true, id: res.body?.after_sales_request?.id }
            } catch (err) {
              if (String(err?.message || "").includes("currently in progress")) {
                fastFailConflicts += 1
              } else {
                ceilingRejections += 1
              }
              return { ok: false }
            }
          })()
        )
      }
      const waveOutcomes = await Promise.all(waveTasks)
      const waveAccepted = waveOutcomes.filter((o) => o.ok).length
      assert.ok(waveAccepted <= 1, "At most one concurrent request per order wave may enter mutex")
    }

    const totalQty = persistedAfterSales.reduce(
      (sum, r) => sum + r.items.reduce((s, it) => s + it.quantity, 0),
      0
    )
    const totalMinor = persistedAfterSales.reduce(
      (sum, r) => sum + BigInt(r.requested_amount_minor),
      0n
    )
    assert.equal(persistedAfterSales.length, 5)
    assert.equal(totalQty, 5)
    assert.equal(totalMinor, 20000n)
    assert.equal(fastFailConflicts, 110)
    assert.equal(ceilingRejections, 5)

    scenarios.push({
      name: "after_sales_120_way_mutex_and_refund_ceiling_conservation",
      concurrency: 120,
      passed: true,
      durationMs: Math.round(performance.now() - t0),
      invariants: {
        order_captured_minor: "20000",
        accepted_requests: persistedAfterSales.length,
        fast_fail_mutex_conflicts: fastFailConflicts,
        ceiling_exhausted_rejections: ceilingRejections,
        total_reserved_qty: totalQty,
        total_reserved_minor: totalMinor.toString(),
      },
    })
  }

  {
    const t0 = performance.now()
    const nowDate = new Date("2026-12-12T10:00:00Z")
    const candidates = []
    const canceledOrderIds = []
    const canceledSet = new Set()

    for (let i = 0; i < 50; i++) {
      candidates.push({
        id: `order_race_${i}`,
        status: "pending",
        created_at: "2026-12-12T08:00:00Z",
        canceled_at: null,
        fulfillments: [],
        payment_collections: [{ payments: [{ id: `pay_${i}`, captures: [] }] }],
      })
    }

    const runOneSweep = () =>
      unpaidTimeoutLib.runUnpaidOrderTimeoutSweep({
        now: nowDate,
        timeoutMinutes: 30,
        listPendingOrders: async () => candidates,
        refetchOrderById: async (orderId) => {
          const idx = Number(orderId.split("_").pop())
          await new Promise((r) => setTimeout(r, 1))
          if (canceledSet.has(orderId)) {
            return { ...candidates[idx], status: "canceled", canceled_at: "2026-12-12T10:00:00Z" }
          }
          if (idx % 2 === 0) {
            return {
              id: orderId,
              status: "pending",
              created_at: "2026-12-12T08:00:00Z",
              canceled_at: null,
              fulfillments: [],
              payment_collections: [
                {
                  payments: [
                    {
                      id: `pay_${idx}`,
                      captures: [{ id: `cap_late_${idx}`, amount: 88 }],
                    },
                  ],
                },
              ],
            }
          }
          return candidates[idx]
        },
        cancelOrder: async (orderId) => {
          const idx = Number(orderId.split("_").pop())
          assert.equal(
            idx % 2,
            1,
            "Must never cancel an order that captured payment during TOCTOU re-fetch"
          )
          assert.equal(canceledSet.has(orderId), false, "Must never double-cancel an order")
          await new Promise((r) => setTimeout(r, 1))
          canceledSet.add(orderId)
          canceledOrderIds.push(orderId)
        },
      })

    const sweepOutcomes = await Promise.all([
      runOneSweep(),
      runOneSweep(),
      runOneSweep(),
      runOneSweep(),
    ])
    const totalCanceledAcrossSweepers = sweepOutcomes.reduce(
      (s, o) => s + o.canceledIds.length,
      0
    )

    assert.equal(canceledOrderIds.length, 25)
    assert.equal(totalCanceledAcrossSweepers, 25)

    scenarios.push({
      name: "unpaid_timeout_4x50_concurrent_sweeper_toctou_capture_race",
      concurrency: 200,
      passed: true,
      durationMs: Math.round(performance.now() - t0),
      invariants: {
        concurrent_sweepers: 4,
        truly_unpaid_canceled_once: canceledOrderIds.length,
        paid_orders_accidentally_canceled: 0,
      },
    })
  }

  {
    const t0 = performance.now()
    let productState = {
      id: "prod_audit_race_1",
      handle: "certified-jacket",
      title: "Certified Jacket",
      status: "draft",
      categories: [{ id: "cat_cert" }],
      metadata: {
        merchant_id: "merch_maikede_self",
        certification_type: "OEKO-TEX",
        certification_number: "OT-999",
      },
    }

    const mockScope = {
      resolve(key) {
        if (key === "query") {
          return {
            graph: async ({ entity }) => {
              if (entity === "product") return { data: [{ ...productState, metadata: { ...productState.metadata } }] }
              if (entity === "product_category") {
                return {
                  data: [{ id: "cat_cert", name: "Apparel", metadata: { required_certifications: ["OEKO-TEX"] } }],
                }
              }
              return { data: [] }
            },
          }
        }
        if (key === "product") {
          return {
            updateProducts: async (_id, patch) => {
              await new Promise((r) => setTimeout(r, 1))
              productState = {
                ...productState,
                ...(patch.status ? { status: patch.status } : {}),
                ...(patch.metadata ? { metadata: { ...patch.metadata } } : {}),
              }
              return productState
            },
          }
        }
        throw new Error(`Unexpected key ${key}`)
      },
    }

    const ops = []
    for (let i = 0; i < 50; i++) {
      if (i % 3 === 0) {
        ops.push(
          submitAuditRoute.POST(
            {
              auth_context: {
                actor_type: "user",
                actor_id: "usr_merch_1",
                auth_identity_id: "id_m1",
              },
              params: { id: "prod_audit_race_1" },
              scope: mockScope,
            },
            createMockRes()
          )
        )
      } else if (i % 3 === 1) {
        ops.push(
          decideAuditRoute.POST(
            {
              auth_context: {
                actor_type: "user",
                actor_id: "usr_plat_1",
                auth_identity_id: "id_p1",
              },
              params: { id: "prod_audit_race_1" },
              body: { action: "approve", note: "Verified certificate", publish: true },
              scope: mockScope,
            },
            createMockRes()
          )
        )
      } else {
        ops.push(
          decideAuditRoute.POST(
            {
              auth_context: {
                actor_type: "user",
                actor_id: "usr_plat_1",
                auth_identity_id: "id_p1",
              },
              params: { id: "prod_audit_race_1" },
              body: { action: "reject", note: "Re-verify attachment scan", publish: false },
              scope: mockScope,
            },
            createMockRes()
          )
        )
      }
    }

    await Promise.all(ops)
    assert.ok(["pending", "approved", "rejected"].includes(productState.metadata.platform_audit_status))
    if (productState.metadata.platform_audit_status === "rejected") {
      assert.equal(productState.status, "draft")
    }

    scenarios.push({
      name: "product_audit_50_way_merchant_platform_lock_race",
      concurrency: 50,
      passed: true,
      durationMs: Math.round(performance.now() - t0),
      invariants: {
        final_audit_status: productState.metadata.platform_audit_status,
        final_product_status: productState.status,
      },
    })
  }

  {
    const t0 = performance.now()
    const orders = []
    const refundIntents = []
    let expectedUsdGross = 0n
    let expectedUsdRefund = 0n
    let expectedEurGross = 0n
    let expectedEurRefund = 0n

    for (let i = 0; i < 1200; i++) {
      const isUsd = i % 2 === 0
      const currency = isUsd ? "usd" : "eur"
      const day = String((i % 28) + 1).padStart(2, "0")
      const hour = String(i % 24).padStart(2, "0")
      const amountCents = BigInt(2500 + (i % 97) * 103)
      const majorStr = `${(amountCents / 100n).toString()}.${(amountCents % 100n)
        .toString()
        .padStart(2, "0")}`
      const payId = `pay_scale_${i}`

      orders.push({
        id: `order_scale_${i}`,
        status: "completed",
        created_at: `2026-12-${day}T${hour}:15:00Z`,
        currency_code: currency,
        metadata: { merchant_id: "merch_maikede_self" },
        payment_collections: [
          {
            payments: [
              {
                id: payId,
                captures: [{ id: `cap_scale_${i}`, raw_amount: { value: majorStr } }],
                refunds: [],
              },
            ],
          },
        ],
      })

      if (isUsd) expectedUsdGross += amountCents
      else expectedEurGross += amountCents

      if (i % 3 === 0) {
        const refMinor = 500n + BigInt(i % 40) * 10n
        refundIntents.push({
          id: `rfi_${String(i).padStart(40, "0")}`,
          payment_id: payId,
          currency_code: currency,
          status: "succeeded",
          amount_minor: refMinor.toString(),
        })
        if (isUsd) expectedUsdRefund += refMinor
        else expectedEurRefund += refMinor
      }
    }

    const parsedQuery = salesReportLib.parseSalesReportQuery({
      from: "2026-11-30",
      to: "2026-12-31",
      granularity: "day",
      timezone: "America/New_York",
    })
    assert.equal(parsedQuery.ok, true)

    const report = salesReportLib.compileSalesReport({
      orders,
      refundIntents,
      afterSales: [],
      query: parsedQuery.value,
      rawFrom: parsedQuery.rawFrom,
      rawTo: parsedQuery.rawTo,
    })
    const elapsedMs = Math.round(performance.now() - t0)

    assert.equal(report.ledgers.usd.gross_captured_minor, expectedUsdGross.toString())
    assert.equal(report.ledgers.usd.refunded_minor, expectedUsdRefund.toString())
    assert.equal(
      report.ledgers.usd.net_sales_minor,
      (expectedUsdGross - expectedUsdRefund).toString()
    )
    assert.equal(report.ledgers.eur.gross_captured_minor, expectedEurGross.toString())
    assert.equal(report.ledgers.eur.refunded_minor, expectedEurRefund.toString())
    assert.equal(
      report.ledgers.eur.net_sales_minor,
      (expectedEurGross - expectedEurRefund).toString()
    )

    const sumUsdBuckets = report.ledgers.usd.buckets.reduce(
      (s, b) => s + BigInt(b.gross_captured_minor),
      0n
    )
    assert.equal(sumUsdBuckets, expectedUsdGross)
    assert.ok(elapsedMs < 2000, `Sales report compilation took ${elapsedMs}ms (>2000ms budget)`)

    scenarios.push({
      name: "sales_report_1200_orders_400_refunds_throughput_and_conservation",
      orders: 1200,
      refunds: refundIntents.length,
      passed: true,
      durationMs: elapsedMs,
      invariants: {
        usd_net_minor: report.ledgers.usd.net_sales_minor,
        eur_net_minor: report.ledgers.eur.net_sales_minor,
        bucket_sum_matches_ledger: true,
      },
    })
  }

  return {
    at: new Date().toISOString(),
    node: process.version,
    passed: scenarios.every((s) => s.passed),
    totalDurationMs: Math.round(performance.now() - startedAt),
    scenarios,
  }
}

async function runCli() {
  const report = await runConcurrencyAndScaleStress()
  mkdirSync(path.join(root, ".quality"), { recursive: true })
  writeFileSync(path.join(root, ".quality/stress.json"), JSON.stringify(report, null, 2) + "\n")
  console.table(
    report.scenarios.map((s) => ({
      name: s.name,
      passed: s.passed,
      durationMs: s.durationMs,
    }))
  )
  process.exitCode = report.passed ? 0 : 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runCli()
}
