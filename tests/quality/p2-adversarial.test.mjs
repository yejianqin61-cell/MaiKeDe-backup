import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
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

const afterSalesContract = loadBackendModule(new URL("src/lib/after-sales-contract.ts", backendDir))
const storeAfterSalesRoute = loadBackendModule(
  new URL("src/api/store/orders/[id]/after-sales/route.ts", backendDir)
)
const adminAfterSalesRoute = loadBackendModule(
  new URL("src/api/admin/after-sales/route.ts", backendDir)
)
const adminTransitionRoute = loadBackendModule(
  new URL("src/api/admin/after-sales/[id]/transition/route.ts", backendDir)
)
const shippingTax = loadBackendModule(new URL("src/lib/shipping-tax-quote.ts", backendDir))
const unpaidTimeout = loadBackendModule(new URL("src/lib/unpaid-order-timeout.ts", backendDir))
const orderTracking = loadBackendModule(new URL("src/lib/order-tracking.ts", backendDir))
const confirmDeliveryRoute = loadBackendModule(
  new URL("src/api/store/orders/[id]/confirm-delivery/route.ts", backendDir)
)
const merchantOwnership = loadBackendModule(new URL("src/lib/merchant-ownership.ts", backendDir))
const { requireOwnCustomer } = loadBackendModule(
  new URL("src/api/auth/customer-author.ts", backendDir)
)

const uuid1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const uuid2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

function createRes() {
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
    status(c) {
      statusCode = c
      return this
    },
    json(payload) {
      body = payload
      return this
    },
  }
}

function asCustomer(customerId, reqProps) {
  const req = {
    header: () => undefined,
    auth_context: { actor_type: "customer", actor_id: customerId, auth_identity_id: `auth_${customerId}` },
    ...reqProps,
  }
  let err
  requireOwnCustomer(req, {}, (e) => {
    err = e
  })
  if (err) throw err
  return req
}

test("parseMajorDecimalToMinor and buildOrderSnapshot prevent float drift and subtract standalone payment refunds without double-subtracting completed after-sales", () => {
  const { parseMajorDecimalToMinor, buildOrderSnapshot } = storeAfterSalesRoute
  assert.equal(parseMajorDecimalToMinor("19.99"), 1999n)
  assert.equal(parseMajorDecimalToMinor(19.99), 1999n)
  assert.equal(parseMajorDecimalToMinor("19.9"), 1990n)
  assert.equal(parseMajorDecimalToMinor("19.9900"), 1999n)
  assert.equal(parseMajorDecimalToMinor("0.01"), 1n)

  for (const invalidMajor of ["10.999", 10.999, 1.005, "1e2", "-10.00", -5, 0, NaN, Infinity, "abc", {}]) {
    assert.equal(parseMajorDecimalToMinor(invalidMajor), 0n)
  }

  const rawOrderWithStandaloneRefund = {
    id: "order_01JSTANDALONE",
    customer_id: "cus_buyer1",
    status: "completed",
    currency_code: "usd",
    items: [{ id: "item_1", quantity: 2 }],
    payment_collections: [
      {
        payments: [
          {
            id: "pay_1",
            captures: [{ raw_amount: { value: "40.00" } }],
            refunds: [
              { id: "ref_standalone", status: "succeeded", raw_amount: { value: "25.00" } },
              { id: "ref_standalone", status: "succeeded", raw_amount: { value: "25.00" } },
              { id: "ref_failed", status: "failed", raw_amount: { value: "10.00" } },
            ],
          },
          {
            id: "pay_canceled",
            canceled_at: "2026-12-12T00:00:00Z",
            captures: [{ raw_amount: { value: "99.00" } }],
          },
        ],
      },
    ],
  }

  const snapStandalone = buildOrderSnapshot(rawOrderWithStandaloneRefund, [])
  assert.equal(snapStandalone.captured_minor, "1500")

  const overDecision = afterSalesContract.validateAfterSalesCreateInput({
    body: {
      business_key: uuid1,
      kind: "refund_only",
      reason_code: "damaged",
      items: [{ line_item_id: "item_1", quantity: 1 }],
      requested_amount_minor: "2000",
    },
    order: snapStandalone,
    authenticatedCustomerId: "cus_buyer1",
    existingRequests: [],
  })
  assert.equal(overDecision.kind, "error")
  assert.equal(overDecision.status, 409)

  const exactDecision = afterSalesContract.validateAfterSalesCreateInput({
    body: {
      business_key: uuid1,
      kind: "refund_only",
      reason_code: "damaged",
      items: [{ line_item_id: "item_1", quantity: 1 }],
      requested_amount_minor: "1500",
    },
    order: snapStandalone,
    authenticatedCustomerId: "cus_buyer1",
    existingRequests: [],
  })
  assert.equal(exactDecision.kind, "create")

  const completedCase = {
    id: "asr_01JDONE",
    order_id: "order_01JSTANDALONE",
    customer_id: "cus_buyer1",
    business_key: uuid1,
    kind: "return_refund",
    reason_code: "damaged",
    reason_note: null,
    items: [{ line_item_id: "item_1", quantity: 1 }],
    requested_amount_minor: "2500",
    currency_code: "usd",
    status: "completed",
    restocked_at: "2026-12-12T01:00:00Z",
    refund_intent_id: `rfi_${"c".repeat(40)}`,
    replacement_order_id: null,
    operator_note: null,
  }
  const snapWithLinkedCase = buildOrderSnapshot(rawOrderWithStandaloneRefund, [completedCase])
  assert.equal(snapWithLinkedCase.captured_minor, "4000")
})

test("after-sales blocks unpaid exchange_rebook and blocks 100%-refund plus free-exchange double-dip in both directions", () => {
  const baseOrder = {
    id: "order_01JCONSERVE",
    customer_id: "cus_buyer",
    status: "completed",
    currency_code: "usd",
    captured_minor: "4000",
    items: [{ id: "item_umb", quantity: 2 }],
  }

  const unpaidExchange = afterSalesContract.validateAfterSalesCreateInput({
    body: {
      business_key: uuid1,
      kind: "exchange_rebook",
      reason_code: "size_mismatch",
      items: [{ line_item_id: "item_umb", quantity: 1 }],
    },
    order: { ...baseOrder, captured_minor: "0" },
    authenticatedCustomerId: "cus_buyer",
    existingRequests: [],
  })
  assert.equal(unpaidExchange.kind, "error")
  assert.equal(unpaidExchange.status, 409)

  const fullRefundActive = [
    {
      id: "asr_01JFULL",
      order_id: baseOrder.id,
      customer_id: "cus_buyer",
      business_key: uuid1,
      kind: "refund_only",
      reason_code: "damaged",
      reason_note: null,
      items: [{ line_item_id: "item_umb", quantity: 1 }],
      requested_amount_minor: "4000",
      currency_code: "usd",
      status: "approved",
      restocked_at: null,
      refund_intent_id: null,
      replacement_order_id: null,
      operator_note: null,
    },
  ]

  const exchangeAfterFullRefund = afterSalesContract.validateAfterSalesCreateInput({
    body: {
      business_key: uuid2,
      kind: "exchange_rebook",
      reason_code: "size_mismatch",
      items: [{ line_item_id: "item_umb", quantity: 1 }],
    },
    order: baseOrder,
    authenticatedCustomerId: "cus_buyer",
    existingRequests: fullRefundActive,
  })
  assert.equal(exchangeAfterFullRefund.kind, "error")
  assert.equal(exchangeAfterFullRefund.status, 409)

  const exchangeActive = [
    {
      ...fullRefundActive[0],
      id: "asr_01JEXCH",
      kind: "exchange_rebook",
      requested_amount_minor: "0",
    },
  ]
  const fullRefundAfterExchange = afterSalesContract.validateAfterSalesCreateInput({
    body: {
      business_key: uuid2,
      kind: "refund_only",
      reason_code: "damaged",
      items: [{ line_item_id: "item_umb", quantity: 1 }],
      requested_amount_minor: "4000",
    },
    order: baseOrder,
    authenticatedCustomerId: "cus_buyer",
    existingRequests: exchangeActive,
  })
  assert.equal(fullRefundAfterExchange.kind, "error")
  assert.equal(fullRefundAfterExchange.status, 409)
})

test("after-sales restock rejects missing inventory/location mappings, routes multi-warehouse fulfillments, compensates partial failures and blocks duplicate replacement_order_id", async () => {
  const missingLocEval = afterSalesContract.evaluateAfterSalesTransition({
    record: {
      id: "asr_01JNOLOC",
      order_id: "order_01J1",
      customer_id: "cus_1",
      business_key: uuid1,
      kind: "return_refund",
      reason_code: "damaged",
      reason_note: null,
      items: [{ line_item_id: "item_1", quantity: 1, inventory_item_id: "inv_1", location_id: null }],
      requested_amount_minor: "1000",
      currency_code: "usd",
      status: "approved",
      restocked_at: null,
      refund_intent_id: null,
      replacement_order_id: null,
      operator_note: null,
    },
    transition: { action: "receive_and_restock" },
  })
  assert.equal(missingLocEval.ok, false)
  assert.equal(missingLocEval.status, 409)

  const multiWarehouseSnap = storeAfterSalesRoute.buildOrderSnapshot({
    id: "order_01JMULTI",
    customer_id: "cus_1",
    status: "completed",
    currency_code: "usd",
    items: [
      { id: "line_us", quantity: 1, variant: { inventory_items: [{ inventory_item_id: "inv_us" }] } },
      { id: "line_eu", quantity: 1, variant: { inventory_items: [{ inventory_item_id: "inv_eu" }] } },
    ],
    fulfillments: [
      { location_id: "loc_canceled", canceled_at: "2026-12-12T00:00:00Z", items: [{ line_item_id: "line_us" }] },
      { location_id: "loc_us", canceled_at: null, items: [{ line_item_id: "line_us" }] },
      { location_id: "loc_eu", canceled_at: null, items: [{ line_item_id: "line_eu" }] },
    ],
    payment_collections: [{ payments: [{ captures: [{ raw_amount: { value: "50.00" } }] }] }],
  })
  assert.equal(multiWarehouseSnap.items[0].location_id, "loc_us")
  assert.equal(multiWarehouseSnap.items[1].location_id, "loc_eu")

  const stock = new Map([
    ["inv_us::loc_us", 5],
    ["inv_eu::loc_eu", 3],
  ])
  const cases = new Map([
    [
      "asr_01JCOMP",
      {
        id: "asr_01JCOMP",
        order_id: "order_01JMULTI",
        customer_id: "cus_1",
        business_key: uuid1,
        kind: "exchange_rebook",
        reason_code: "damaged",
        reason_note: null,
        items: [
          { line_item_id: "line_us", quantity: 2, inventory_item_id: "inv_us", location_id: "loc_us" },
          { line_item_id: "line_eu", quantity: 1, inventory_item_id: "inv_eu", location_id: "loc_eu" },
        ],
        requested_amount_minor: "0",
        currency_code: "usd",
        status: "approved",
        restocked_at: null,
        refund_intent_id: null,
        replacement_order_id: null,
        operator_note: null,
      },
    ],
    [
      "asr_01JUSED",
      {
        id: "asr_01JUSED",
        order_id: "order_01JOTHER",
        customer_id: "cus_1",
        business_key: uuid2,
        kind: "exchange_rebook",
        reason_code: "damaged",
        reason_note: null,
        items: [{ line_item_id: "line_us", quantity: 1, inventory_item_id: "inv_us", location_id: "loc_us" }],
        requested_amount_minor: "0",
        currency_code: "usd",
        status: "completed",
        restocked_at: "2026-12-12T01:00:00Z",
        refund_intent_id: null,
        replacement_order_id: "order_01JREPLSHARED",
        operator_note: null,
      },
    ],
  ])

  let failSecondWarehouse = true
  const scope = {
    resolve(key) {
      if (key === "after_sales") {
        return {
          async listAfterSalesRequests(filter) {
            return [...cases.values()].filter((row) =>
              Object.entries(filter).every(([k, v]) => row[k] === v)
            )
          },
          async updateAfterSalesRequests(patch) {
            const updated = { ...cases.get(patch.id), ...patch }
            cases.set(patch.id, updated)
            return updated
          },
        }
      }
      if (key === "inventory") {
        return {
          async adjustInventory(invId, locId, delta) {
            if (failSecondWarehouse && locId === "loc_eu" && delta > 0) {
              throw new Error("Warehouse EU lock timeout")
            }
            const k = `${invId}::${locId}`
            stock.set(k, (stock.get(k) ?? 0) + delta)
          },
        }
      }
      if (key === "query") {
        return {
          async graph({ filters }) {
            if (filters.id === "order_01JREPLSHARED") {
              return { data: [{ id: "order_01JREPLSHARED", customer_id: "cus_1", status: "pending", canceled_at: null }] }
            }
            return { data: [] }
          },
        }
      }
      throw new Error(`Unexpected token: ${String(key)}`)
    },
  }

  await assert.rejects(
    () =>
      adminTransitionRoute.POST(
        { params: { id: "asr_01JCOMP" }, body: { action: "receive_and_restock" }, scope },
        createRes()
      ),
    /Warehouse EU lock timeout/
  )
  assert.equal(stock.get("inv_us::loc_us"), 5)
  assert.equal(stock.get("inv_eu::loc_eu"), 3)
  assert.equal(cases.get("asr_01JCOMP").status, "approved")
  assert.equal(cases.get("asr_01JCOMP").restocked_at, null)

  failSecondWarehouse = false
  await adminTransitionRoute.POST(
    { params: { id: "asr_01JCOMP" }, body: { action: "receive_and_restock" }, scope },
    createRes()
  )
  assert.equal(stock.get("inv_us::loc_us"), 7)
  assert.equal(stock.get("inv_eu::loc_eu"), 4)

  await assert.rejects(
    () =>
      adminTransitionRoute.POST(
        {
          params: { id: "asr_01JCOMP" },
          body: { action: "complete", replacement_order_id: "order_01JREPLSHARED" },
          scope,
        },
        createRes()
      ),
    /already linked to another after-sales case/
  )

  await assert.rejects(
    () => adminAfterSalesRoute.GET({ query: ["invalid-array"], scope }, createRes()),
    /Invalid query parameters/
  )
})

test("shipping-tax engine enforces region-currency pairing, sanitizes province, handles >2^31 gram weights and rejects prototype pollution", () => {
  assert.deepEqual(
    shippingTax.estimateShippingAndTax({
      country_code: "us",
      province: "CA",
      currency_code: "eur",
      items: [{ quantity: 1, unit_price_minor: 2000 }],
    }),
    { deliverable: false, reason: "invalid_input", message: "US destinations require USD currency" }
  )

  assert.deepEqual(
    shippingTax.estimateShippingAndTax({
      country_code: "de",
      currency_code: "usd",
      items: [{ quantity: 1, unit_price_minor: 2000 }],
    }),
    { deliverable: false, reason: "invalid_input", message: "European destinations require EUR currency" }
  )

  assert.equal(
    shippingTax.estimateShippingAndTax({
      country_code: "de",
      province: "<script>alert(1)</script>",
      currency_code: "eur",
      items: [{ quantity: 1, unit_price_minor: 2000 }],
    }).deliverable,
    false
  )

  const protoInput = JSON.parse('{"__proto__":{"x":1},"country_code":"de","currency_code":"eur","items":[{"quantity":1,"unit_price_minor":1000}]}')
  assert.equal(shippingTax.estimateShippingAndTax(protoInput).deliverable, false)

  const heavyItems = Array.from({ length: 10 }, () => ({
    quantity: 1_000,
    unit_price_minor: 0,
    weight_grams: 500_000,
  }))
  const heavyQuote = shippingTax.estimateShippingAndTax({
    country_code: "de",
    currency_code: "eur",
    items: heavyItems,
  })
  assert.equal(heavyQuote.deliverable, true)
  assert.equal(heavyQuote.total_weight_grams, 5_000_000_000)
  assert.ok(Number.isSafeInteger(heavyQuote.shipping_minor) && heavyQuote.shipping_minor > 0)
})

test("unpaid-order-timeout, order-tracking, confirm-delivery and merchant-ownership enforce payment and sanitization invariants", async () => {
  assert.equal(unpaidTimeout.parseUnpaidTimeoutMinutes(["45"]), 30)
  assert.equal(unpaidTimeout.shouldCancelUnpaidOrder({ id: "order_1", status: "completed" }, new Date()), false)
  assert.equal(unpaidTimeout.shouldCancelUnpaidOrder({ id: "order_1", status: "archived" }, new Date()), false)
  assert.equal(unpaidTimeout.shouldCancelUnpaidOrder({ id: "order_1", status: "pending" }, "not-a-date"), false)

  const unpaidWithLabel = {
    id: "order_01JUNPAIDSHIP",
    customer_id: "cus_owner",
    status: "pending",
    payment_status: "not_paid",
    created_at: "2026-12-12T00:00:00Z",
    payment_collections: [{ status: "not_paid", payments: [] }],
    fulfillments: [
      {
        id: "ful_draft",
        shipped_at: "2026-12-12T01:00:00Z",
        labels: [{ tracking_number: "DHL1234567890", tracking_url: "https://www.dhl.com/track" }],
      },
    ],
  }
  const unpaidSummary = orderTracking.buildOrderTrackingSummary(unpaidWithLabel)
  assert.equal(unpaidSummary.can_confirm_delivery, false)

  await assert.rejects(
    () =>
      confirmDeliveryRoute.POST(
        asCustomer("cus_owner", {
          params: { id: "order_01JUNPAIDSHIP" },
          body: {},
          scope: {
            resolve(key) {
              if (key === "query") return { async graph() { return { data: [unpaidWithLabel] } } }
              throw new Error(`Should not resolve ${String(key)} for unpaid order`)
            },
          },
        }),
        createRes()
      ),
    /Order must be shipped and active/
  )

  const paidViaCaptureRecord = orderTracking.buildOrderTrackingSummary({
    ...unpaidWithLabel,
    payment_collections: [
      {
        status: "completed",
        payments: [{ captures: [{ id: "cap_1", created_at: "2026-12-12T00:02:00Z" }] }],
      },
    ],
  })
  assert.equal(paidViaCaptureRecord.can_confirm_delivery, true)
  assert.equal(paidViaCaptureRecord.milestones.find((m) => m.key === "paid")?.reached, true)

  const dirtyMerchant = merchantOwnership.resolveProductMerchant({
    id: "prod_1",
    metadata: {
      merchant_id: "merch_partner_01",
      merchant_code: "partner-01",
      merchant_name_en: "Partner\r\nStore\u0000Inc",
      merchant_name_zh: "合作\t商家\u0007",
    },
  })
  assert.equal(dirtyMerchant.merchant_name_en, "Partner Store Inc")
  assert.equal(dirtyMerchant.merchant_name_zh, "合作 商家")
})
