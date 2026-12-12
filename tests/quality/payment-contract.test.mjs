import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import test from "node:test"
import { fileURLToPath } from "node:url"

const backend = new URL("../../maikede-backend/apps/backend/", import.meta.url)
const require = createRequire(new URL("package.json", backend))
const typescript = require("typescript")
const typescriptModules = new Map()

function loadPaymentModule(url) {
  const filename = fileURLToPath(url)
  if (typescriptModules.has(filename)) return typescriptModules.get(filename).exports
  const loaded = { exports: {} }
  typescriptModules.set(filename, loaded)
  const { outputText } = typescript.transpileModule(readFileSync(url, "utf8"), {
    fileName: filename,
    compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2022 },
  })
  const loadDependency = (specifier) => specifier.startsWith(".")
    ? loadPaymentModule(new URL(specifier.endsWith(".ts") ? specifier : `${specifier}.ts`, url))
    : createRequire(url)(specifier)
  new Function("module", "exports", "require", outputText)(loaded, loaded.exports, loadDependency)
  return loaded.exports
}

const payment = new URL("src/modules/paypal/", backend)
const { PayPalPaymentProviderService } = loadPaymentModule(new URL("service.ts", payment))
const { PayPalRestClient } = loadPaymentModule(new URL("paypal-client.ts", payment))
const { signRefundAuthorization } = loadPaymentModule(new URL("src/lib/refund-authorization.ts", backend))
const guardSecret = "fixture-paypal-contract-refund-guard-secret"
const orderId = "FIXTURE-ORDER"
const captureId = "FIXTURE-CAPTURE"
const collections = "/v2/checkout/orders"
const orderPath = `${collections}/${orderId}`
const refundPath = `/v2/payments/captures/${captureId}/refund`
const tokenPath = "/v1/oauth2/token"

function paypalOptions(fetch, extra = {}) {
  return {
    client_id: "fixture-client",
    client_secret: "fixture-secret",
    refund_guard_secret: guardSecret,
    environment: "sandbox",
    fetch_impl: fetch,
    ...extra,
  }
}

function refundKey(intent, capture, now) {
  return signRefundAuthorization({ intent_id: `rfi_${intent}`, capture_id: capture, amount: "5.00", currency_code: "usd", environment: "sandbox", expires_at: now + 250_000 }, guardSecret, now)
}

function completedOrder(value = "19.99", id = orderId, capture = captureId) {
  const amount = { currency_code: "USD", value }
  return {
    id,
    status: "COMPLETED",
    purchase_units: [{
      reference_id: "default",
      amount,
      payments: { captures: [{ id: capture, status: "COMPLETED", amount }] },
    }],
  }
}

function buildProvider(respond) {
  const requests = []
  const fetch = async (url, init) => {
    const path = new URL(url).pathname
    const request = { path, method: init?.method, requestId: new Headers(init?.headers).get("PayPal-Request-Id") }
    requests.push(request)
    if (path === tokenPath) return Response.json({ access_token: "fixture-token", expires_in: 300 })
    return respond(request)
  }
  const logger = { warn() {} }
  return { service: new PayPalPaymentProviderService({ logger }, paypalOptions(fetch)), requests }
}

async function initiate(service, key = "fixture-session") {
  const response = await service.initiatePayment({
    amount: { value: "19.990000", precision: 20 },
    currency_code: "usd",
    context: { idempotency_key: key },
  })
  assert.equal(response.data?.contract_version, 2)
  assert.equal(response.data?.amount, "19.99")
  return response.data
}

async function verifyNotSuccessful(action) {
  const [outcome] = await Promise.allSettled([Promise.resolve().then(action)])
  if (outcome.status === "fulfilled") {
    assert.equal(outcome.value.status, "error")
    assert.equal(outcome.value.data?.capture_id ?? null, null)
  }
}

test("legacy scaled PayPal sessions cannot continue to authorization", async () => {
  const { service, requests } = buildProvider(() => Response.json(completedOrder("0.20")))
  await verifyNotSuccessful(() => service.authorizePayment({
    data: { id: orderId, amount: "0.20", currency_code: "usd" },
    context: { idempotency_key: "legacy-session" },
  }))
  assert.deepEqual(requests, [])
})

test("a versioned 19.99 payment does not accept a remote 0.20 capture", async () => {
  const { service, requests } = buildProvider(({ path }) => path === collections
    ? Response.json({ id: orderId, status: "CREATED" })
    : Response.json(completedOrder("0.20")))
  const data = await initiate(service)
  await verifyNotSuccessful(() => service.authorizePayment({
    data,
    context: { idempotency_key: "fixture-session" },
  }))
  assert.equal(requests.some(({ path, method }) => path === orderPath && method === "GET"), true)
  assert.equal(requests.some(({ path }) => path.endsWith("/capture")), false)
})

test("untrusted client data cannot change the expected amount or the captured reference", async () => {
  const { service, requests } = buildProvider(({ path }) => path === collections
    ? Response.json({ id: orderId, status: "CREATED" })
    : Response.json(completedOrder()))
  const data = await initiate(service)
  const response = await service.authorizePayment({
    data: { ...data, client: { id: "CLIENT-ORDER", amount: "0.20", capture_id: "CLIENT-CAPTURE", currency_code: "eur" } },
    context: { idempotency_key: "fixture-session" },
  })
  assert.equal(response.status, "captured")
  assert.equal(response.data?.capture_id, captureId)
  assert.equal(response.data?.amount, "19.99")
  assert.equal(response.data?.currency_code, "usd")
  assert.equal(requests.filter(({ method }) => method === "GET")[0]?.path, orderPath)
})

test("a new session clears reserved fields even after Medusa merges the initial client data", async () => {
  const { service } = buildProvider(() => Response.json({ id: orderId, status: "CREATED" }))
  const clientData = {
    capture_id: "CLIENT-CAPTURE",
    capture_verified: true,
    refund_ids: ["CLIENT-REFUND"],
    last_refund_id: "CLIENT-REFUND",
    approve_url: "https://example.invalid/fixture",
  }
  const response = await service.initiatePayment({
    amount: 19.99,
    currency_code: "usd",
    data: clientData,
    context: { idempotency_key: "fixture-session" },
  })
  const stored = { ...clientData, ...response.data }
  assert.equal(stored.capture_id, null)
  assert.equal(stored.capture_verified, false)
  assert.deepEqual(stored.refund_ids, [])
  assert.equal(stored.last_refund_id, null)
  assert.equal(stored.approve_url, null)
})

test("a PayPal request deadline covers headers received with a hanging response body", { timeout: 1500 }, async () => {
  let bodyRead = false
  let bodySignal
  let orderCalls = 0
  const client = new PayPalRestClient(paypalOptions(async (url, init) => {
    if (new URL(url).pathname === tokenPath) {
      return Response.json({ access_token: "fixture-token", expires_in: 300 })
    }
    orderCalls++
    bodySignal = init?.signal
    return {
      status: 200,
      ok: true,
      text() {
        bodyRead = true
        return new Promise(() => {})
      },
    }
  }, { request_timeout_ms: 20 }))

  await assert.rejects(client.getOrder(orderId))
  assert.equal(bodyRead, true)
  assert.equal(bodySignal?.aborted, true)
  assert.equal(orderCalls, 1)
})

test("provider retries and separate refunds on one capture send the right request IDs", async () => {
  const { service, requests } = buildProvider(({ path }) => {
    if (path === collections) return Response.json({ id: orderId, status: "CREATED" })
    if (path === refundPath) {
      return Response.json({ id: "FIXTURE-REFUND", status: "COMPLETED", amount: { currency_code: "USD", value: "5.00" } })
    }
    return Response.json(completedOrder())
  })
  const data = await initiate(service)
  const captured = await service.authorizePayment({ data, context: { idempotency_key: "fixture-session" } })
  assert.equal(captured.status, "captured")

  const now = Date.now()
  for (const key of ["refund-a", "refund-b", "refund-a"]) {
    await service.refundPayment({ data: captured.data, amount: 5, context: { idempotency_key: refundKey(key, captureId, now) } })
  }
  const refundIds = requests.filter(({ path }) => path === refundPath).map(({ requestId }) => requestId)
  assert.equal(refundIds.length, 3)
  for (const id of refundIds) assert.ok(id && id.length <= 38)
  assert.notEqual(refundIds[0], refundIds[1])
  assert.equal(refundIds[0], refundIds[2])
})

test("the same refund business key does not cross capture boundaries", async () => {
  const otherOrder = "SECOND-FIXTURE-ORDER"
  const otherCapture = "SECOND-FIXTURE-CAPTURE"
  const otherRefundPath = `/v2/payments/captures/${otherCapture}/refund`
  const orderIds = [orderId, otherOrder][Symbol.iterator]()
  const { service, requests } = buildProvider(({ path }) => {
    if (path === collections) return Response.json({ id: orderIds.next().value, status: "CREATED" })
    if (path === refundPath || path === otherRefundPath) {
      return Response.json({ id: "FIXTURE-REFUND", status: "COMPLETED", amount: { currency_code: "USD", value: "5.00" } })
    }
    if (path === orderPath) return Response.json(completedOrder())
    if (path === `${collections}/${otherOrder}`) return Response.json(completedOrder("19.99", otherOrder, otherCapture))
    assert.fail(`Unexpected fixture request: ${path}`)
  })
  const now = Date.now()
  const firstKey = refundKey("shared-fixture-intent", captureId, now)
  for (const key of ["session-a", "session-b"]) {
    const captured = await service.authorizePayment({ data: await initiate(service, key) })
    assert.equal(captured.status, "captured")
    if (captured.data.capture_id === otherCapture) {
      const count = requests.length
      await assert.rejects(service.refundPayment({ data: captured.data, amount: 5, context: { idempotency_key: firstKey } }), /authorization/i)
      assert.equal(requests.length, count)
    }
    const authorization = refundKey("shared-fixture-intent", captured.data.capture_id, now)
    await service.refundPayment({ data: captured.data, amount: 5, context: { idempotency_key: authorization } })
  }
  const refunds = requests.filter(({ path }) => path.endsWith("/refund"))
  assert.deepEqual(refunds.map(({ path }) => path), [refundPath, otherRefundPath])
  for (const { requestId } of refunds) assert.match(requestId, /^[a-f0-9]{38}$/)
  assert.notEqual(refunds[0].requestId, refunds[1].requestId)
})

test("PayPal HTTP errors exclude response data and order identifiers from logs", async () => {
  const client = new PayPalRestClient(paypalOptions(async (url) => new URL(url).pathname === tokenPath
    ? Response.json({ access_token: "fixture-token", expires_in: 300 })
    : Response.json({ access_token: "private-fixture-token", payer_email: "fixture@example.invalid" }, { status: 503 })))

  await assert.rejects(client.getOrder(orderId), (error) => {
    assert.equal(error.status, 503)
    for (const text of [error.message, JSON.stringify(error), String(error.stack)]) {
      assert.doesNotMatch(text, /private-fixture-token|fixture@example\.invalid|FIXTURE-ORDER/)
    }
    return true
  })
})
