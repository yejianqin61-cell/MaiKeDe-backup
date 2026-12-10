import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import test from "node:test"
import { fileURLToPath } from "node:url"

const backend = new URL("../../maikede-backend/apps/backend/", import.meta.url)
const require = createRequire(new URL("package.json", backend))
const typescript = require("typescript")
const cache = new Map()

function loadModule(url) {
  const filename = fileURLToPath(url)
  if (cache.has(filename)) return cache.get(filename).exports
  const module = { exports: {} }
  cache.set(filename, module)
  const { outputText } = typescript.transpileModule(readFileSync(url, "utf8"), {
    fileName: filename,
    compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2022 },
  })
  const loadDependency = (specifier) => specifier.startsWith(".")
    ? loadModule(new URL(specifier.endsWith(".ts") ? specifier : `${specifier}.ts`, url))
    : createRequire(url)(specifier)
  new Function("module", "exports", "require", outputText)(module, module.exports, loadDependency)
  return module.exports
}

const { assertRefundGuardSecret, signRefundAuthorization, verifyRefundAuthorization } = loadModule(new URL("src/lib/refund-authorization.ts", backend))
const { PayPalPaymentProviderService } = loadModule(new URL("src/modules/paypal/service.ts", backend))
const { denyNativeRefund, denyWorkflowMutation, guardPayPalOrderCancellation } = loadModule(new URL("src/api/admin/refund-safety.ts", backend))

const secret = "synthetic-refund-test-secret-for-hmac-only"
const intentId = `rfi_${"a".repeat(24)}`
const captureId = "AUTH-FIXTURE-CAPTURE"
const orderId = "AUTH-FIXTURE-ORDER"
const stableTime = 1_800_000_000_000
const authorization = {
  intent_id: intentId,
  capture_id: captureId,
  amount: "5.00",
  currency_code: "usd",
  environment: "sandbox",
  expires_at: stableTime + 300_000,
}

function providerFixture({ guard = secret, environment = "sandbox" } = {}) {
  const calls = []
  const service = new PayPalPaymentProviderService({ logger: { warn() {} } }, {
    client_id: "synthetic-client",
    client_secret: "synthetic-oauth-secret",
    refund_guard_secret: guard,
    environment,
    fetch_impl: async (input, init) => {
      const pathname = new URL(input).pathname
      calls.push({ pathname, method: init?.method, body: init?.body })
      if (pathname === "/v1/oauth2/token") return Response.json({ access_token: "synthetic-token", expires_in: 300 })
      if (pathname === "/v2/checkout/orders") return Response.json({ id: orderId, status: "CREATED" })
      if (pathname === `/v2/checkout/orders/${orderId}`) {
        return Response.json({ id: orderId, status: "APPROVED", purchase_units: [{ amount: { currency_code: "USD", value: "19.99" } }] })
      }
      if (pathname === `/v2/payments/captures/${captureId}/refund`) {
        return Response.json({
          id: "AUTH-FIXTURE-REFUND", status: "COMPLETED", amount: { currency_code: "USD", value: "5.00" },
          invoice_id: intentId, links: [{ rel: "up", href: `https://api-m.sandbox.paypal.com/v2/payments/captures/${captureId}` }],
        })
      }
      throw new Error("Unexpected request in refund authorization fixture")
    },
  })
  return { service, calls }
}

const paymentData = {
  id: orderId,
  status: "COMPLETED",
  amount: "19.99",
  currency_code: "usd",
  environment: "sandbox",
  contract_version: 2,
  refund_policy_version: 1,
  capture_id: captureId,
  capture_verified: true,
  refund_references: {},
  refund_reconciliation: {},
}

function rejectsAuthorization(token, params, key, options) {
  let result
  try {
    result = verifyRefundAuthorization(token, params, key, options)
  } catch (error) {
    assert.ok(error instanceof Error)
    return
  }
  assert.ok(!result, "The invalid capability was accepted")
}

test("refund authority is stable, expiring, and bound to the canonical intent and payment evidence", () => {
  const token = signRefundAuthorization(authorization, secret, stableTime)
  assert.equal(signRefundAuthorization({ ...authorization }, secret, stableTime), token)
  assert.match(token, /^rf1\.[^.]+\.\d+\.[a-f0-9]{64}$/)
  assert.ok(token.length <= 255)
  const claims = { intent_id: intentId, expires_at: authorization.expires_at }
  assert.deepEqual(verifyRefundAuthorization(token, authorization, secret, { now: stableTime }), claims)
  const { capture_id, amount, currency_code, environment } = authorization
  assert.deepEqual(verifyRefundAuthorization(token, { capture_id, amount, currency_code, environment }, secret, { now: stableTime }), claims)
  for (const changed of [
    { intent_id: `rfi_${"b".repeat(24)}` },
    { capture_id: "UNRELATED-FIXTURE-CAPTURE" },
    { amount: "5.01" },
    { currency_code: "eur" },
    { environment: "live" },
    { expires_at: authorization.expires_at - 1 },
  ]) {
    rejectsAuthorization(token, { ...authorization, ...changed }, secret, { now: stableTime })
  }
  rejectsAuthorization(token, authorization, "different-synthetic-test-key-for-refunds", { now: stableTime })
  rejectsAuthorization(token, authorization, secret, { now: stableTime - 1, allowExpiredForRead: true })
  rejectsAuthorization(token, authorization, secret, { now: authorization.expires_at + 1 })
  assert.deepEqual(verifyRefundAuthorization(token, authorization, secret, {
    now: authorization.expires_at + 1, allowExpiredForRead: true,
  }), claims)
  rejectsAuthorization(token, { ...authorization, amount: "6.00" }, secret, {
    now: authorization.expires_at + 1, allowExpiredForRead: true,
  })
})

test("the refund guard secret policy measures UTF-8 bytes", () => {
  assert.throws(() => assertRefundGuardSecret("é".repeat(15) + "a"))
  assert.doesNotThrow(() => assertRefundGuardSecret("é".repeat(16)))
  assert.throws(() => assertRefundGuardSecret("é".repeat(2048) + "a"))
})

test("the provider rejects unsigned, expired or mismatched refunds before spending any network request", async () => {
  const now = Date.now()
  const allowed = signRefundAuthorization({ ...authorization, expires_at: now + 240_000 }, secret, now)
  const expired = signRefundAuthorization({ ...authorization, expires_at: now - 1 }, secret, now - 1000)
  const changed = allowed.slice(0, -1) + (allowed.endsWith("a") ? "b" : "a")
  const cases = [
    { token: "00000000-0000-4000-8000-000000000001" },
    { token: changed },
    { token: expired },
    { token: allowed, amount: 6 },
    { token: allowed, data: { ...paymentData, capture_id: "ANOTHER-CAPTURE" } },
    { token: allowed, data: { ...paymentData, currency_code: "eur" } },
    { token: allowed, data: { ...paymentData, environment: "sandbox" }, environment: "live" },
    { token: allowed, data: { ...paymentData, refund_policy_version: undefined } },
    { token: allowed, guard: "" },
  ]
  for (const entry of cases) {
    const { service, calls } = providerFixture(entry)
    await assert.rejects(service.refundPayment({
      data: entry.data ?? paymentData,
      amount: entry.amount ?? 5,
      context: { idempotency_key: entry.token },
    }))
    assert.deepEqual(calls, [])
  }
})

test("the verified refund capability can dispatch a correctly matched synthetic refund", async () => {
  const { service, calls } = providerFixture()
  const now = Date.now()
  const token = signRefundAuthorization({ ...authorization, expires_at: now + 240_000 }, secret, now)
  const result = await service.refundPayment({ data: paymentData, amount: 5, context: { idempotency_key: token } })
  assert.equal(result.data?.last_refund_id, "AUTH-FIXTURE-REFUND")
  const dispatches = calls.filter(({ pathname }) => pathname.endsWith("/refund"))
  assert.equal(dispatches.length, 1)
  assert.equal(dispatches[0].method, "POST")
  assert.deepEqual(JSON.parse(dispatches[0].body).amount, { currency_code: "USD", value: "5.00" })
})

test("a missing guard secret cannot create a PayPal order or capture an approved order", async () => {
  const { service, calls } = providerFixture({ guard: "" })
  await assert.rejects(service.initiatePayment({ amount: 19.99, currency_code: "usd", context: { idempotency_key: "synthetic-session" } }))
  assert.deepEqual(calls, [])
  const data = { ...paymentData, capture_id: null, capture_verified: false, status: "APPROVED" }
  const [outcome] = await Promise.allSettled([service.authorizePayment({ data })])
  if (outcome.status === "fulfilled") assert.equal(outcome.value.status, "error")
  await assert.rejects(service.capturePayment({ data }))
  assert.deepEqual(calls.filter(({ method, pathname }) => method === "POST" && !pathname.endsWith("/token")), [])
})

test("initial payment state overwrites client-supplied refund policy and reconciliation maps", async () => {
  const { service } = providerFixture()
  const clientData = {
    refund_policy_version: 99,
    refund_references: { fixture: "CLIENT-REFUND" },
    refund_reconciliation: { fixture: "CLIENT-REFUND" },
  }
  const result = await service.initiatePayment({ amount: 19.99, currency_code: "usd", data: clientData, context: { idempotency_key: "synthetic-session" } })
  const stored = { ...clientData, ...result.data }
  assert.equal(stored.refund_policy_version, 1)
  assert.deepEqual(stored.refund_references, {})
  assert.deepEqual(stored.refund_reconciliation, {})
})

async function checkMiddleware(middleware, req) {
  let continued = false
  let rejection
  let status
  const response = {
    status(value) { status = value; return this },
    json() { return this },
    send() { return this },
    end() { return this },
  }
  try {
    await middleware(req, response, (error) => {
      if (error) rejection = error
      else continued = true
    })
  } catch (error) {
    rejection = error
  }
  return { continued, rejection, status }
}

function assertDenied(outcome) {
  assert.equal(outcome.continued, false)
  if (outcome.rejection) {
    assert.notEqual(outcome.rejection.name, "TypeError")
    return
  }
  assert.ok(outcome.status >= 400 && outcome.status < 500)
}

test("native refunds and arbitrary workflow mutations cannot continue even with a key", async () => {
  for (const [middleware, pathname] of [
    [denyNativeRefund, "/admin/payments/pay_fixture/refund"],
    [denyWorkflowMutation, "/admin/workflows-executions/refund-payment-workflow/run"],
  ]) {
    const req = { method: "POST", path: pathname, url: pathname, body: { idempotency_key: "ordinary-key" } }
    assertDenied(await checkMiddleware(middleware, req))
  }
})

test("order cancellation does not count failed, pending or malformed refunds as settled", async () => {
  const reqFor = (provider, refunds, overrides = {}) => {
    const payments = [{
      provider_id: provider,
      currency_code: "usd",
      captures: [{ id: "capt_fixture", raw_amount: { value: "19.990000" } }],
      refunds,
      ...overrides,
    }]
    const id = "order_01KCREFUNDFIXTURE0123456789"
    const graph = async ({ filters }) => {
      assert.equal(filters.id, id)
      return { data: [{ id, payment_collections: [{ payments }] }] }
    }
    return { method: "POST", params: { id }, scope: { resolve: () => ({ graph }) } }
  }
  const refund = (value, status = "succeeded", id = "ref_fixture") => ({ id, raw_amount: { value }, status })
  for (const refunds of [
    [refund("19.99", "failed")],
    [refund("19.99", "pending")],
    [refund("19.98")],
    [refund("19.9899999999999999999")],
    [refund("20.00")],
    [refund("NaN")],
    [refund("19.99"), refund("1.00", "pending", "ref_pending")],
    [refund("10.00"), refund("9.99")],
    [{ id: "ref_imprecise", amount: 19.99, status: "succeeded" }],
  ]) {
    assertDenied(await checkMiddleware(guardPayPalOrderCancellation, reqFor("pp_paypal_sandbox", refunds)))
  }
  for (const overrides of [{ captures: [] }, { captures: undefined }, { refunds: undefined }, { provider_id: null }, { currency_code: "jpy" }]) {
    assertDenied(await checkMiddleware(guardPayPalOrderCancellation, reqFor("pp_paypal_sandbox", [refund("19.99")], overrides)))
  }
  const fullyRefunded = await checkMiddleware(guardPayPalOrderCancellation, reqFor("pp_paypal_sandbox", [refund("9.99"), refund("10.00", "succeeded", "ref_other")]))
  assert.equal(fullyRefunded.continued, true)
  const nonPayPal = await checkMiddleware(guardPayPalOrderCancellation, reqFor("pp_system_default", []))
  assert.equal(nonPayPal.continued, true)
})
