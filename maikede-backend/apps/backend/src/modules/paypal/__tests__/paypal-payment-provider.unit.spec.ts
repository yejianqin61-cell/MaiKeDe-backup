import { PayPalPaymentProviderService, toMajorUnitString } from "../service"
import type { PayPalProviderOptions } from "../types"
import { PayPalRestClient } from "../paypal-client"
import { signRefundAuthorization } from "../../../lib/refund-authorization"

type MockRoute = {
  name: string
  match: (url: string, init: RequestInit) => boolean
  reply: (
    url: string,
    init: RequestInit
  ) => { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }>
}

type RecordedCall = {
  url: string
  method: string
  headers: Record<string, string>
  body?: string
}

function createMockFetch(routes: MockRoute[]) {
  const calls: RecordedCall[] = []

  const fetchImpl = (async (input: any, init: any = {}) => {
    const url = typeof input === "string" ? input : String(input?.url ?? input)
    const headers: Record<string, string> = {}
    const rawHeaders = init?.headers ?? {}
    if (typeof rawHeaders.forEach === "function") {
      rawHeaders.forEach((value: string, key: string) => {
        headers[key.toLowerCase()] = value
      })
    } else {
      Object.entries(rawHeaders).forEach(([key, value]) => {
        headers[key.toLowerCase()] = String(value)
      })
    }
    calls.push({
      url,
      method: (init?.method ?? "GET").toUpperCase(),
      headers,
      body: init?.body as string | undefined,
    })

    const route = routes.find((candidate) => candidate.match(url, init))
    if (!route) {
      return new Response(
        JSON.stringify({ name: "NO_ROUTE", message: `No mock route for ${url}` }),
        { status: 599, headers: { "Content-Type": "application/json" } }
      )
    }

    const { status = 200, body = null } = await route.reply(url, init)
    const responseBody =
      body === null || body === undefined
        ? null
        : typeof body === "string"
          ? body
          : JSON.stringify(body)
    return new Response(responseBody, {
      status,
      headers: { "Content-Type": "application/json" },
    })
  }) as unknown as typeof fetch

  return { fetchImpl, calls }
}

const SANDBOX = "https://api-m.sandbox.paypal.com"
const LIVE = "https://api-m.paypal.com"
const refundGuardSecret = "fixture-refund-guard-key-32-bytes-or-more"

const tokenRoute: MockRoute = {
  name: "token",
  match: (url) => url.endsWith("/v1/oauth2/token"),
  reply: () => ({ body: { access_token: "test-token", expires_in: 3600 } }),
}

function createService(routes: MockRoute[], options: Partial<PayPalProviderOptions> = {}) {
  const { fetchImpl, calls } = createMockFetch(routes)
  const logger = {
    warn: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  }

  const service = new PayPalPaymentProviderService(
    { logger } as never,
    {
      client_id: "test-client-id",
      client_secret: "test-client-secret",
      refund_guard_secret: refundGuardSecret,
      environment: "sandbox",
      fetch_impl: fetchImpl,
      ...options,
    }
  )

  return { service, calls, logger }
}

function createClient(routes: MockRoute[]) {
  const { fetchImpl, calls } = createMockFetch(routes)
  return { client: new PayPalRestClient({ client_id: "fixture-client", client_secret: "fixture-secret", fetch_impl: fetchImpl }), calls }
}

function jsonBody(call: RecordedCall | undefined) {
  return call?.body ? JSON.parse(call.body) : undefined
}

function completedOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: "ORDER-1",
    status: "COMPLETED",
    purchase_units: [
      {
        amount: { currency_code: "USD", value: "19.99" },
        payments: { captures: [{ id: "CAPTURE-1", status: "COMPLETED", amount: { currency_code: "USD", value: "19.99" } }] },
      },
    ],
    ...overrides,
  }
}

function sessionData(overrides: Record<string, unknown> = {}) {
  return { id: "ORDER-1", amount: "19.99", currency_code: "usd", contract_version: 2, environment: "sandbox", refund_policy_version: 1, ...overrides }
}

async function expectRequestDeadline(request: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const guard = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Test exceeded its outer guard")), 300)
  })
  try {
    await expect(Promise.race([request, guard])).rejects.toThrow(/PayPal.*timed out/i)
  } finally {
    clearTimeout(timer)
  }
}

const sessionContext = { idempotency_key: "payses_fixture" }
function signedRefundContext(intent = "refund_fixture", now = Date.now()) {
  return { idempotency_key: signRefundAuthorization({
    intent_id: `rfi_${intent}`,
    capture_id: "CAPTURE-1",
    amount: "5.00",
    currency_code: "usd",
    environment: "sandbox",
    expires_at: now + 250_000,
  }, refundGuardSecret, now) }
}

describe("toMajorUnitString", () => {
  it.each([
    [19.99, "19.99"],
    [10.5, "10.50"],
    ["9.99", "9.99"],
    [0.05, "0.05"],
    [1, "1.00"],
  ])("formats major units %p as %p", (input, expected) => {
    expect(toMajorUnitString(input)).toBe(expected)
  })

  it("accepts raw value objects", () => {
    expect(toMajorUnitString({ value: "19.99" })).toBe("19.99")
  })

  it("accepts Medusa BigNumberRawValue shapes with precision", () => {
    expect(toMajorUnitString({ value: "19.990000000000000000", precision: 20 })).toBe("19.99")
    expect(toMajorUnitString({ value: "1999", precision: 0 })).toBe("1999.00")
  })
})

describe("PayPalPaymentProviderService", () => {
  it("uses the paypal identifier so the provider is registered as pp_paypal_sandbox", () => {
    expect(PayPalPaymentProviderService.identifier).toBe("paypal")
  })

  describe("options", () => {
    it("accepts sandbox and live environments and absent credentials", () => {
      expect(() => PayPalPaymentProviderService.validateOptions({})).not.toThrow()
      expect(() =>
        PayPalPaymentProviderService.validateOptions({ environment: "sandbox" })
      ).not.toThrow()
      expect(() =>
        PayPalPaymentProviderService.validateOptions({ environment: "live" })
      ).not.toThrow()
    })

    it("rejects unknown environments", () => {
      expect(() =>
        PayPalPaymentProviderService.validateOptions({ environment: "production" })
      ).toThrow(/sandbox.*live/)
    })

    it("warns but does not throw when credentials are missing", () => {
      const { logger } = createService([], { client_id: undefined, client_secret: undefined })
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("PAYPAL_CLIENT_ID"))
    })
  })

  describe("initiatePayment", () => {
    it("creates a PayPal order and returns the session data", async () => {
      const { service, calls } = createService([
        tokenRoute,
        {
          name: "create-order",
          match: (url, init) =>
            url === `${SANDBOX}/v2/checkout/orders` && init.method === "POST",
          reply: () => ({
            body: {
              id: "ORDER-1",
              status: "CREATED",
              links: [
                { rel: "self", href: `${SANDBOX}/v2/checkout/orders/ORDER-1` },
                {
                  rel: "approve",
                  href: "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-1",
                },
              ],
            },
          }),
        },
      ])

      const result = await service.initiatePayment({ context: sessionContext,
        amount: 19.99 as never,
        currency_code: "usd",
      } as never)

      expect(result).toEqual({
        id: "ORDER-1",
        data: {
          id: "ORDER-1",
          status: "CREATED",
          approve_url: "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-1",
          amount: "19.99",
          currency_code: "usd",
          environment: "sandbox",
          contract_version: 2,
          refund_policy_version: 1,
          refund_references: {},
          refund_reconciliation: {},
          capture_id: null,
          capture_verified: false,
          refund_ids: [],
          last_refund_id: null,
        },
      })

      const tokenCall = calls.find((call) => call.url === `${SANDBOX}/v1/oauth2/token`)
      expect(tokenCall?.method).toBe("POST")
      expect(tokenCall?.headers.authorization).toBe(
        `Basic ${Buffer.from("test-client-id:test-client-secret").toString("base64")}`
      )
      expect(tokenCall?.body).toBe("grant_type=client_credentials")

      const orderCall = calls.find((call) => call.url === `${SANDBOX}/v2/checkout/orders`)
      expect(orderCall?.method).toBe("POST")
      expect(orderCall?.headers.authorization).toBe("Bearer test-token")

      const body = jsonBody(orderCall)
      expect(body.intent).toBe("CAPTURE")
      expect(body.purchase_units[0].amount).toEqual({ currency_code: "USD", value: "19.99" })
    })

    it("clears customer-supplied reserved fields before the payment module merges data", async () => {
      const inputData = { capture_id: "CLIENT-CAPTURE", capture_verified: true, refund_ids: ["CLIENT-REFUND"], last_refund_id: "CLIENT-REFUND", approve_url: "https://example.invalid/phishing" }
      const { service } = createService([
        tokenRoute,
        { name: "create", match: () => true, reply: () => ({ body: { id: "ORDER-1", status: "CREATED", links: [] } }) },
      ])
      const result = await service.initiatePayment({ context: sessionContext, amount: 19.99, currency_code: "usd", data: inputData } as never)
      expect({ ...inputData, ...result.data }).toEqual(expect.objectContaining({
        capture_id: null,
        capture_verified: false,
        refund_ids: [],
        last_refund_id: null,
        approve_url: null,
      }))
    })

    it("reuses the cached OAuth token across API calls", async () => {
      const { service, calls } = createService([
        tokenRoute,
        {
          name: "create-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders`,
          reply: () => ({ body: { id: "ORDER-1", status: "CREATED", links: [] } }),
        },
        {
          name: "get-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1`,
          reply: () => ({ body: { id: "ORDER-1", status: "CREATED" } }),
        },
      ])

      await service.initiatePayment({ context: sessionContext, amount: 100 as never, currency_code: "usd" } as never)
      await service.getPaymentStatus({ data: sessionData() } as never)

      expect(calls.filter((call) => call.url === `${SANDBOX}/v1/oauth2/token`)).toHaveLength(1)
    })

    it("fails fast without credentials and never calls PayPal", async () => {
      const { service, calls } = createService([], {
        client_id: undefined,
        client_secret: undefined,
      })

      await expect(
        service.initiatePayment({ context: sessionContext, amount: 19.99 as never, currency_code: "usd" } as never)
      ).rejects.toThrow(/not configured/i)
      expect(calls).toHaveLength(0)
    })

    it("surfaces PayPal API errors", async () => {
      const { service } = createService([
        tokenRoute,
        {
          name: "create-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders`,
          reply: () => ({ status: 422, body: { name: "UNPROCESSABLE_ENTITY" } }),
        },
      ])

      await expect(
        service.initiatePayment({ context: sessionContext, amount: 19.99 as never, currency_code: "usd" } as never)
      ).rejects.toThrow(/failed with status 422/)
    })

    it("targets the live API when PAYPAL_ENVIRONMENT=live", async () => {
      const { service, calls } = createService(
        [
          {
            name: "token",
            match: (url) => url === `${LIVE}/v1/oauth2/token`,
            reply: () => ({ body: { access_token: "live-token", expires_in: 3600 } }),
          },
          {
            name: "create-order",
            match: (url) => url === `${LIVE}/v2/checkout/orders`,
            reply: () => ({ body: { id: "ORDER-LIVE", status: "CREATED", links: [] } }),
          },
        ],
        { environment: "live" }
      )

      const result = await service.initiatePayment({ context: sessionContext,
        amount: 19.99 as never,
        currency_code: "usd",
      } as never)

      expect(result.data?.environment).toBe("live")
      expect(calls[0].url.startsWith(LIVE)).toBe(true)
    })
  })

  describe("amount validation", () => {
    it.each([0, -1, NaN, Infinity, 19.999, "not-a-number", null, undefined])("rejects invalid major amount %p before any HTTP request", async (amount) => {
      for (const operation of ["initiatePayment", "updatePayment", "refundPayment"] as const) {
        const { service, calls } = createService([
          tokenRoute,
          { name: "fallback", match: () => true, reply: () => ({ body: completedOrder() }) },
        ])
        await expect(service[operation]({ context: sessionContext,
          amount,
          currency_code: "usd",
          data: { id: "ORDER-1", capture_id: "CAPTURE-1", amount: "19.99", currency_code: "usd", contract_version: 2, capture_verified: true, status: "COMPLETED" },
        } as never)).rejects.toThrow()
        expect(calls).toHaveLength(0)
      }
    })

    it.each(["jpy", "", "unknown"])("rejects unverified currency %p before any HTTP request", async (currency) => {
      for (const operation of ["initiatePayment", "updatePayment", "refundPayment"] as const) {
        const { service, calls } = createService([
          tokenRoute,
          { name: "fallback", match: () => true, reply: () => ({ body: completedOrder() }) },
        ])
        await expect(service[operation]({ context: sessionContext,
          amount: 5,
          currency_code: currency,
          data: { id: "ORDER-1", capture_id: "CAPTURE-1", amount: "19.99", currency_code: currency, contract_version: 2, capture_verified: true, status: "COMPLETED" },
        } as never)).rejects.toThrow()
        expect(calls).toHaveLength(0)
      }
    })

    it("sends a euro major amount without scaling", async () => {
      const { service, calls } = createService([
        tokenRoute,
        { name: "create", match: () => true, reply: () => ({ body: { id: "ORDER-EUR", status: "CREATED" } }) },
      ])
      await service.initiatePayment({ context: sessionContext, amount: "19.99", currency_code: "eur" } as never)
      expect(jsonBody(calls.find((call) => call.url.endsWith("/orders"))).purchase_units[0].amount).toEqual({ currency_code: "EUR", value: "19.99" })
    })
  })

  describe("authorizePayment", () => {
    it("captures an APPROVED order and reports captured", async () => {
      const { service, calls } = createService([
        tokenRoute,
        {
          name: "get-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1`,
          reply: () => ({ body: { id: "ORDER-1", status: "APPROVED", purchase_units: [{ amount: { currency_code: "USD", value: "19.99" } }] } }),
        },
        {
          name: "capture-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1/capture`,
          reply: () => ({ body: completedOrder() }),
        },
      ])

      const result = await service.authorizePayment({
        data: sessionData(),
      } as never)

      expect(result.status).toBe("captured")
      expect(result.data).toEqual(
        expect.objectContaining({
          id: "ORDER-1",
          status: "COMPLETED",
          capture_id: "CAPTURE-1",
          amount: "19.99",
          currency_code: "usd",
        })
      )
      expect(
        calls.some((call) => call.url === `${SANDBOX}/v2/checkout/orders/ORDER-1/capture`)
      ).toBe(true)
    })

    it("does not capture twice when the order is already COMPLETED", async () => {
      const { service, calls } = createService([
        tokenRoute,
        {
          name: "get-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1`,
          reply: () => ({ body: completedOrder() }),
        },
      ])

      const result = await service.authorizePayment({ data: sessionData() } as never)

      expect(result.status).toBe("captured")
      expect(result.data?.capture_id).toBe("CAPTURE-1")
      expect(calls.some((call) => call.url.endsWith("/capture"))).toBe(false)
    })

    it("reports pending while the buyer has not approved", async () => {
      const { service } = createService([
        tokenRoute,
        {
          name: "get-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1`,
          reply: () => ({ body: { id: "ORDER-1", status: "CREATED" } }),
        },
      ])

      const result = await service.authorizePayment({ data: sessionData() } as never)
      expect(result.status).toBe("pending")
    })

    it("reports canceled for VOIDED orders", async () => {
      const { service } = createService([
        tokenRoute,
        {
          name: "get-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1`,
          reply: () => ({ body: { id: "ORDER-1", status: "VOIDED" } }),
        },
      ])

      const result = await service.authorizePayment({ data: sessionData() } as never)
      expect(result.status).toBe("canceled")
    })

    it("rejects payment data without an order id", async () => {
      const { service } = createService([])
      await expect(service.authorizePayment({ data: {} } as never)).rejects.toThrow(
        /order id/
      )
    })
  })

  describe("verified capture contract", () => {
    it("rejects legacy scaled sessions before any monetary operation or status query", async () => {
      for (const operation of ["authorizePayment", "capturePayment", "updatePayment", "refundPayment", "cancelPayment"] as const) {
        const { service, calls } = createService([
          tokenRoute,
          { name: "order", match: () => true, reply: () => ({ body: completedOrder() }) },
        ])
        const data = { id: "ORDER-1", amount: "0.20", currency_code: "usd", capture_id: "CAPTURE-1", client: { contract_version: 2, amount: "19.99" } }
        await expect(service[operation]({ context: sessionContext, data, amount: 5, currency_code: "usd" } as never)).rejects.toThrow(/contract|legacy|recreate/i)
        expect(await service.getPaymentStatus({ data } as never)).toEqual({ status: "error" })
        expect(calls).toHaveLength(0)
      }
    })

    it.each([
      { name: "missing capture", change: (order: any) => { order.purchase_units[0].payments.captures = [] } },
      { name: "missing capture id", change: (order: any) => { delete order.purchase_units[0].payments.captures[0].id } },
      { name: "missing capture status", change: (order: any) => { delete order.purchase_units[0].payments.captures[0].status } },
      { name: "pending capture", change: (order: any) => { order.purchase_units[0].payments.captures[0].status = "PENDING" } },
      { name: "missing capture amount", change: (order: any) => { delete order.purchase_units[0].payments.captures[0].amount } },
      { name: "wrong capture amount", change: (order: any) => { order.purchase_units[0].payments.captures[0].amount.value = "0.20" } },
      { name: "wrong unit amount", change: (order: any) => { order.purchase_units[0].amount.value = "0.20" } },
      { name: "wrong currency", change: (order: any) => { order.purchase_units[0].payments.captures[0].amount.currency_code = "EUR" } },
      { name: "wrong order", change: (order: any) => { order.id = "OTHER-ORDER" } },
      { name: "multiple captures", change: (order: any) => { order.purchase_units[0].payments.captures.push({ ...order.purchase_units[0].payments.captures[0], id: "CAPTURE-2" }) } },
      { name: "multiple units", change: (order: any) => { order.purchase_units.push(order.purchase_units[0]) } },
    ])("does not accept $name as payment evidence", async ({ change }) => {
      const order = completedOrder()
      change(order)
      const { service } = createService([
        tokenRoute,
        { name: "order", match: () => true, reply: () => ({ body: order }) },
      ])
      const result = await service.authorizePayment({ data: sessionData({ capture_id: "STALE-CAPTURE" }) } as never)
      expect(result.status).toBe("error")
      expect(result.data?.capture_id ?? null).toBeNull()
      await expect(service.capturePayment({ data: sessionData() } as never)).rejects.toThrow()
    })

    it("checks approved order totals before issuing capture", async () => {
      const { service, calls } = createService([
        tokenRoute,
        { name: "order", match: () => true, reply: () => ({ body: completedOrder({ status: "APPROVED", purchase_units: [{ amount: { currency_code: "USD", value: "0.20" } }] }) }) },
      ])
      const result = await service.authorizePayment({ data: sessionData() } as never)
      expect(result.status).toBe("error")
      expect(calls.some((call) => call.url.endsWith("/capture"))).toBe(false)
    })
  })

  describe("capturePayment", () => {
    it("is idempotent once a capture id is recorded", async () => {
      const { service, calls } = createService([])
      const data = sessionData({ status: "COMPLETED", capture_id: "CAPTURE-1", capture_verified: true })

      const result = await service.capturePayment({ data } as never)

      expect(result.data).toEqual(data)
      expect(calls).toHaveLength(0)
    })

    it("captures an approved order after checking its amount", async () => {
      const { service } = createService([
        tokenRoute,
        {
          name: "get-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1`,
          reply: () => ({ body: { id: "ORDER-1", status: "APPROVED", purchase_units: [{ amount: { currency_code: "USD", value: "19.99" } }] } }),
        },
        {
          name: "capture-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1/capture`,
          reply: () => ({ body: completedOrder() }),
        },
      ])

      const result = await service.capturePayment({ data: sessionData() } as never)
      expect(result.data?.status).toBe("COMPLETED")
      expect(result.data?.capture_id).toBe("CAPTURE-1")
    })
  })

  describe("refund authorization", () => {
    it("replaces caller-supplied refund maps and policy on creation", async () => {
      const { service } = createService([
        tokenRoute,
        { name: "create", match: () => true, reply: () => ({ body: { id: "ORDER-1", status: "CREATED" } }) },
      ])
      const requested = { refund_policy_version: 900, refund_references: { fake: "refund" }, refund_reconciliation: { fake: "refund" } }
      const result = await service.initiatePayment({ data: requested, amount: 19.99, currency_code: "usd", context: sessionContext } as never)
      const persisted = { ...requested, ...result.data }
      expect(persisted.refund_policy_version).toBe(1)
      expect(persisted.refund_references).toEqual({})
      expect(persisted.refund_reconciliation).toEqual({})
    })

    it("rejects an ordinary business key before any refund HTTP request", async () => {
      const { service, calls } = createService([
        tokenRoute,
        { name: "refund", match: () => true, reply: () => ({ body: { id: "REFUND-1", status: "COMPLETED", amount: { currency_code: "USD", value: "5.00" } } }) },
      ])
      await expect(service.refundPayment({ amount: 5, data: sessionData({ status: "COMPLETED", capture_id: "CAPTURE-1", capture_verified: true, refund_policy_version: 1 }), context: { idempotency_key: "ordinary-refund-key" } } as never)).rejects.toThrow(/authoriz|signed|guard/i)
      expect(calls).toHaveLength(0)
    })

    it("does not create a new payment without refund guard configuration", async () => {
      const { service, calls } = createService([
        tokenRoute,
        { name: "create", match: () => true, reply: () => ({ body: { id: "ORDER-1", status: "CREATED" } }) },
      ], { refund_guard_secret: undefined })
      await expect(service.initiatePayment({ amount: 19.99, currency_code: "usd", context: sessionContext } as never)).rejects.toThrow(/guard|configuration/i)
      expect(calls).toHaveLength(0)
    })

    it("does not capture an approved payment when refund guard configuration is missing", async () => {
      const { service, calls } = createService([
        tokenRoute,
        { name: "get", match: (url) => !url.endsWith("/capture"), reply: () => ({ body: { id: "ORDER-1", status: "APPROVED", purchase_units: [{ amount: { currency_code: "USD", value: "19.99" } }] } }) },
        { name: "capture", match: () => true, reply: () => ({ body: completedOrder() }) },
      ], { refund_guard_secret: undefined })
      await expect(service.authorizePayment({ data: sessionData({ refund_policy_version: 1 }) } as never)).rejects.toThrow(/guard|configuration/i)
      expect(calls.filter((call) => call.url.endsWith("/capture"))).toHaveLength(0)
    })
  })

  describe("refundPayment", () => {
    it("does not post a refund if its lease expires during OAuth refresh", async () => {
      const now = 1_800_000_000_000
      const clock = jest.spyOn(Date, "now").mockReturnValue(now)
      try {
        const { service, calls } = createService([
          { ...tokenRoute, reply: () => {
            clock.mockReturnValue(now + 250_000)
            return { body: { access_token: "fixture-token", expires_in: 300 } }
          } },
        ])
        await expect(service.refundPayment({ amount: 5, context: signedRefundContext("refund_fixture", now),
          data: sessionData({ status: "COMPLETED", capture_id: "CAPTURE-1", capture_verified: true }),
        } as never)).rejects.toThrow(/expired before dispatch/i)
        expect(calls.map(({ url }) => url)).toEqual([`${SANDBOX}/v1/oauth2/token`])
      } finally {
        clock.mockRestore()
      }
    })

    it("recovers expired signed authority only by checking the mapped refund at the fixed GET endpoint", async () => {
      const target = `${SANDBOX}/v2/payments/refunds/REFUND-1`
      const { service, calls } = createService([
        tokenRoute,
        {
          name: "verified-refund",
          match: (url, init) => url === target && init.method === "GET",
          reply: (_url, init) => {
            expect(init.redirect).toBe("error")
            return { body: {
              id: "REFUND-1", status: "COMPLETED", invoice_id: "rfi_refund_fixture", amount: { currency_code: "USD", value: "5.00" },
              links: [{ rel: "up", href: `${SANDBOX}/v2/payments/captures/CAPTURE-1` }],
            } }
          },
        },
      ])
      const result = await service.refundPayment({
        context: signedRefundContext("refund_fixture", Date.now() - 300_000),
        data: sessionData({ status: "COMPLETED", capture_id: "CAPTURE-1", capture_verified: true, refund_reconciliation: { rfi_refund_fixture: "REFUND-1" } }),
        amount: 5,
      } as never)
      expect(result.data?.last_refund_id).toBe("REFUND-1")
      expect(result.data?.refund_references).toEqual({ rfi_refund_fixture: "REFUND-1" })
      expect(calls.filter((call) => !call.url.endsWith("/oauth2/token"))).toEqual([expect.objectContaining({ url: target, method: "GET" })])
    })

    it.each([
      { id: "NOT-THE-REQUESTED-REFUND" },
      { status: "PENDING" },
      { invoice_id: "rfi_other" },
      { amount: { currency_code: "USD", value: "5.01" } },
      { amount: { currency_code: "EUR", value: "5.00" } },
      { links: [{ rel: "up", href: `${SANDBOX}/v2/payments/captures/OTHER` }] },
      { links: [{ rel: "up", href: "https://evidence-fixture.invalid/v2/payments/captures/CAPTURE-1" }] },
    ])("does not accept or follow altered reconciliation evidence %p", async (override) => {
      const { client, calls } = createClient([
        tokenRoute,
        { name: "evidence", match: (url) => url === `${SANDBOX}/v2/payments/refunds/REFUND-1`, reply: () => ({ body: {
          id: "REFUND-1", status: "COMPLETED", invoice_id: "rfi_refund_fixture",
          amount: { currency_code: "USD", value: "5.00" }, links: [{ rel: "up", href: `${SANDBOX}/v2/payments/captures/CAPTURE-1` }],
          ...override,
        } }) },
      ])
      await expect(client.getVerifiedRefund({ refund_id: "REFUND-1", intent_id: "rfi_refund_fixture", capture_id: "CAPTURE-1", amount_value: "5.00", currency_code: "usd" })).rejects.toThrow(/evidence/i)
      expect(calls.filter((call) => !call.url.endsWith("/oauth2/token"))).toEqual([expect.objectContaining({ url: `${SANDBOX}/v2/payments/refunds/REFUND-1`, method: "GET" })])
    })

    it("refunds the original capture with the requested amount", async () => {
      const { service, calls } = createService([
        tokenRoute,
        {
          name: "refund",
          match: (url) => url === `${SANDBOX}/v2/payments/captures/CAPTURE-1/refund`,
          reply: () => ({ status: 201, body: { id: "REFUND-1", status: "COMPLETED", amount: { currency_code: "USD", value: "5.00" } } }),
        },
      ])

      const result = await service.refundPayment({ context: signedRefundContext(),
        data: sessionData({ capture_id: "CAPTURE-1", capture_verified: true, status: "COMPLETED" }),
        amount: 5 as never,
      } as never)

      const refundCall = calls.find((call) => call.url.endsWith("/refund"))
      expect(refundCall?.headers.prefer).toBe("return=representation")
      expect(jsonBody(refundCall)).toEqual({
        amount: { currency_code: "USD", value: "5.00" },
        invoice_id: "rfi_refund_fixture",
      })
      expect(result.data?.last_refund_id).toBe("REFUND-1")
      expect(result.data?.refund_ids).toEqual(["REFUND-1"])
    })

    it.each([
      { id: "REFUND-1", status: "PENDING" },
      { id: "REFUND-1", status: "FAILED" },
      { status: "COMPLETED" },
      { id: "REFUND-1", status: "COMPLETED" },
      { id: "REFUND-1", status: "COMPLETED", amount: { currency_code: "USD", value: "6.00" } },
      { id: "REFUND-1", status: "COMPLETED", amount: { currency_code: "EUR", value: "5.00" } },
    ])("does not report an incomplete refund as successful: %p", async (refund) => {
      const { service } = createService([
        tokenRoute,
        { name: "refund", match: () => true, reply: () => ({ body: refund }) },
      ])
      await expect(service.refundPayment({ context: signedRefundContext(),
        data: sessionData({ status: "COMPLETED", capture_id: "CAPTURE-1", capture_verified: true }),
        amount: 5,
      } as never)).rejects.toThrow(/refund/i)
    })

    it("does not trust an unverified capture reference when refunding", async () => {
      const { service, calls } = createService([
        tokenRoute,
        { name: "refund", match: () => true, reply: () => ({ body: { id: "REFUND-1", status: "COMPLETED", amount: { currency_code: "USD", value: "5.00" } } }) },
      ])
      await expect(service.refundPayment({ context: signedRefundContext(), data: sessionData({ capture_id: "STALE-CAPTURE" }), amount: 5 } as never)).rejects.toThrow(/capture/i)
      expect(calls).toHaveLength(0)
    })

    it("refuses to refund an uncaptured payment", async () => {
      const { service } = createService([])
      await expect(
        service.refundPayment({ context: signedRefundContext(), data: sessionData(), amount: 5 as never } as never)
      ).rejects.toThrow(/capture id/)
    })
  })

  describe("cancelPayment", () => {
    it("voids an un-captured order", async () => {
      const { service, calls } = createService([
        tokenRoute,
        {
          name: "cancel-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1/cancel`,
          reply: () => ({ status: 204, body: null }),
        },
      ])

      const result = await service.cancelPayment({
        data: sessionData({ status: "CREATED" }),
      } as never)

      expect(result.data?.status).toBe("VOIDED")
      expect(calls.some((call) => call.url.endsWith("/cancel"))).toBe(true)
    })

    it("never voids a captured order", async () => {
      const { service, calls } = createService([])
      const data = sessionData({ status: "COMPLETED", capture_id: "CAPTURE-1", capture_verified: true })

      await expect(service.cancelPayment({ data } as never)).rejects.toThrow(/refund/i)
      expect(calls).toHaveLength(0)
    })
  })

  describe("getPaymentStatus", () => {
    it.each([
      ["APPROVED", "pending"],
      ["COMPLETED", "captured"],
      ["VOIDED", "canceled"],
      ["CREATED", "pending"],
      ["PAYER_ACTION_REQUIRED", "pending"],
      ["SOMETHING_NEW", "error"],
    ])("maps PayPal status %p to %p", async (paypalStatus, expected) => {
      const { service } = createService([
        tokenRoute,
        {
          name: "get-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1`,
          reply: () => ({ body: completedOrder({ status: paypalStatus }) }),
        },
      ])

      const result = await service.getPaymentStatus({ data: sessionData() } as never)
      expect(result.status).toBe(expected)
    })

    it("returns error without credentials and without calling PayPal", async () => {
      const { service, calls } = createService([], {
        client_id: undefined,
        client_secret: undefined,
      })

      const result = await service.getPaymentStatus({ data: sessionData() } as never)
      expect(result.status).toBe("error")
      expect(calls).toHaveLength(0)
    })

    it("returns error when PayPal answers with an API error", async () => {
      const { service } = createService([
        tokenRoute,
        {
          name: "get-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1`,
          reply: () => ({ status: 500, body: { message: "boom" } }),
        },
      ])

      const result = await service.getPaymentStatus({ data: sessionData() } as never)
      expect(result.status).toBe("error")
    })
  })

  describe("gateway error privacy", () => {
    it("keeps raw response bodies and resource references out of propagated errors", async () => {
      const { client } = createClient([
        tokenRoute,
        { name: "get", match: () => true, reply: () => ({ status: 500, body: { access_token: "fixture-sensitive-token", payer: { email: "private@example.invalid" } } }) },
      ])
      let failure: any
      try {
        await client.getOrder("ORDER-PRIVATE")
      } catch (error) {
        failure = error
      }
      expect(failure).toBeInstanceOf(Error)
      expect(failure.status).toBe(500)
      expect(JSON.stringify(failure)).not.toMatch(/fixture-sensitive|private@example|access_token|payer/)
      expect(failure.message).not.toContain("ORDER-PRIVATE")
    })
  })

  describe("OAuth concurrency and expiry", () => {
    it("shares one OAuth request across ten concurrent API calls", async () => {
      let release: () => void = () => {}
      const gate = new Promise<void>((resolve) => { release = resolve })
      const { client, calls } = createClient([
        { name: "token", match: (url) => url.endsWith("/token"), reply: async () => { await gate; return { body: { access_token: "fixture-token", expires_in: 300 } } } },
        { name: "get", match: () => true, reply: () => ({ body: completedOrder() }) },
      ])
      const pending = Promise.all(Array.from({ length: 10 }, () => client.getOrder("ORDER-1")))
      await new Promise((resolve) => setImmediate(resolve))
      release()
      await pending
      expect(calls.filter((call) => call.url.endsWith("/token"))).toHaveLength(1)
    })

    it("releases a failed OAuth request so the next attempt can recover", async () => {
      let attempts = 0
      const { client } = createClient([
        { name: "token", match: (url) => url.endsWith("/token"), reply: () => ++attempts === 1 ? { status: 500 } : { body: { access_token: "fixture-token", expires_in: 300 } } },
        { name: "get", match: () => true, reply: () => ({ body: completedOrder() }) },
      ])
      await expect(client.getOrder("ORDER-1")).rejects.toThrow(/status 500/)
      expect((await client.getOrder("ORDER-1")).id).toBe("ORDER-1")
      expect(attempts).toBe(2)
    })

    it("never caches a ten-second token for sixty seconds", async () => {
      const clock = jest.spyOn(Date, "now").mockReturnValue(0)
      try {
        const { client, calls } = createClient([
          { name: "token", match: (url) => url.endsWith("/token"), reply: () => ({ body: { access_token: "fixture-token", expires_in: 10 } }) },
          { name: "get", match: () => true, reply: () => ({ body: completedOrder() }) },
        ])
        await client.getOrder("ORDER-1")
        clock.mockReturnValue(11000)
        await client.getOrder("ORDER-1")
        expect(calls.filter((call) => call.url.endsWith("/token"))).toHaveLength(2)
      } finally {
        clock.mockRestore()
      }
    })

    it.each([0, -1, NaN, undefined])("rejects invalid OAuth lifetime %p before an API operation", async (expires_in) => {
      const { client, calls } = createClient([
        { name: "token", match: (url) => url.endsWith("/token"), reply: () => ({ body: { access_token: "fixture-token", expires_in } }) },
        { name: "get", match: () => true, reply: () => ({ body: completedOrder() }) },
      ])
      await expect(client.getOrder("ORDER-1")).rejects.toThrow(/token/i)
      expect(calls).toHaveLength(1)
    })

    it.each([{}, 123])("rejects a non-string OAuth token %p", async (access_token) => {
      const { client, calls } = createClient([
        { name: "token", match: (url) => url.endsWith("/token"), reply: () => ({ body: { access_token, expires_in: 300 } }) },
        { name: "get", match: () => true, reply: () => ({ body: completedOrder() }) },
      ])
      await expect(client.getOrder("ORDER-1")).rejects.toThrow(/token/i)
      expect(calls).toHaveLength(1)
    })
  })

  describe("request deadlines", () => {
    it("bounds a hanging OAuth request and aborts it", async () => {
      let signal: AbortSignal | null | undefined
      const { service, calls } = createService([
        { name: "token", match: () => true, reply: (_url, init) => { signal = init.signal; return new Promise(() => {}) } },
      ], { request_timeout_ms: 20 })
      await expectRequestDeadline(service.initiatePayment({ amount: 19.99, currency_code: "usd", context: sessionContext } as never))
      expect(calls).toHaveLength(1)
      expect(signal?.aborted).toBe(true)
    })

    it("does not retry a hanging creation POST after its outcome becomes unknown", async () => {
      let signal: AbortSignal | null | undefined
      const { service, calls } = createService([
        tokenRoute,
        { name: "create", match: () => true, reply: (_url, init) => { signal = init.signal; return new Promise(() => {}) } },
      ], { request_timeout_ms: 20 })
      await expectRequestDeadline(service.initiatePayment({ amount: 19.99, currency_code: "usd", context: sessionContext } as never))
      expect(calls.filter((call) => call.url.endsWith("/orders"))).toHaveLength(1)
      expect(signal?.aborted).toBe(true)
    })

    it("keeps the deadline active while reading a response body", async () => {
      let signal: AbortSignal | null | undefined
      let bodyRead = false
      const client = new PayPalRestClient({
        client_id: "fixture-client",
        client_secret: "fixture-secret",
        request_timeout_ms: 20,
        fetch_impl: (async (url: any, init: RequestInit) => {
          if (String(url).endsWith("/token")) return Response.json({ access_token: "fixture-token", expires_in: 300 })
          signal = init.signal
          return { status: 200, ok: true, text: () => { bodyRead = true; return new Promise(() => {}) } }
        }) as never,
      })
      await expectRequestDeadline(client.getOrder("ORDER-1"))
      expect(bodyRead).toBe(true)
      expect(signal?.aborted).toBe(true)
    })

    it.each([0, 9, 60001, 1.5, NaN])("rejects unsafe request timeout %p", (request_timeout_ms) => {
      expect(() => new PayPalRestClient({ request_timeout_ms } as never)).toThrow(/timeout/i)
      expect(() => PayPalPaymentProviderService.validateOptions({ request_timeout_ms } as never)).toThrow(/timeout/i)
    })
  })

  describe("provider request identities", () => {
    it("keeps creation request IDs stable for one business key and distinct for another", async () => {
      const { service, calls } = createService([
        tokenRoute,
        { name: "create", match: () => true, reply: () => ({ body: { id: "ORDER-1", status: "CREATED" } }) },
      ])
      for (const key of ["session-a", "session-b", "session-a"]) {
        await service.initiatePayment({ amount: 19.99, currency_code: "usd", context: { idempotency_key: key } } as never)
      }
      const keys = calls.filter((call) => call.url.endsWith("/orders")).map((call) => call.headers["paypal-request-id"])
      expect(keys).toHaveLength(3)
      keys.forEach((key) => expect(key).toMatch(/^[a-f0-9]{38}$/))
      expect(keys[0]).toBe(keys[2])
      expect(keys[0]).not.toBe(keys[1])
    })

    it("uses the same capture key across authorization and admin capture contexts", async () => {
      const keys: (string | undefined)[] = []
      for (const operation of ["authorizePayment", "capturePayment"] as const) {
        const { service, calls } = createService([
          tokenRoute,
          { name: "get", match: (url) => !url.endsWith("/capture"), reply: () => ({ body: { id: "ORDER-1", status: "APPROVED", purchase_units: [{ amount: { currency_code: "USD", value: "19.99" } }] } }) },
          { name: "capture", match: () => true, reply: () => ({ body: completedOrder() }) },
        ])
        await service[operation]({ data: sessionData(), context: { idempotency_key: operation } } as never)
        keys.push(calls.find((call) => call.url.endsWith("/capture"))?.headers["paypal-request-id"])
      }
      expect(keys[0]).toMatch(/^[a-f0-9]{38}$/)
      expect(keys[0]).toBe(keys[1])
    })

    it("separates distinct partial refunds but preserves one refund retry identity", async () => {
      const { service, calls } = createService([
        tokenRoute,
        { name: "refund", match: () => true, reply: () => ({ body: { id: "REFUND-1", status: "COMPLETED", amount: { currency_code: "USD", value: "5.00" } } }) },
      ])
      const now = Date.now()
      for (const key of ["refund-a", "refund-b", "refund-a"]) {
        await service.refundPayment({ amount: 5, data: sessionData({ status: "COMPLETED", capture_id: "CAPTURE-1", capture_verified: true }), context: signedRefundContext(key, now) } as never)
      }
      const keys = calls.filter((call) => call.url.endsWith("/refund")).map((call) => call.headers["paypal-request-id"])
      keys.forEach((key) => expect(key).toMatch(/^[a-f0-9]{38}$/))
      expect(keys[0]).not.toBe(keys[1])
      expect(keys[0]).toBe(keys[2])
    })

    it.each(["initiatePayment", "refundPayment"] as const)("requires a request key before %s can contact PayPal", async (operation) => {
      const { service, calls } = createService([
        tokenRoute,
        { name: "fallback", match: () => true, reply: () => ({ body: { id: "REFUND-1", status: "COMPLETED", amount: { currency_code: "USD", value: "5.00" } } }) },
      ])
      await expect(service[operation]({ amount: 5, currency_code: "usd", data: sessionData({ status: "COMPLETED", capture_id: "CAPTURE-1", capture_verified: true }) } as never)).rejects.toThrow(operation === "refundPayment" ? /signed refund authorization/i : /idempotency|business key/i)
      expect(calls).toHaveLength(0)
    })
  })

  describe("updatePayment / retrievePayment / deletePayment", () => {
    it("patches the order amount", async () => {
      const { service, calls } = createService([
        tokenRoute,
        {
          name: "patch-order",
          match: (url, init) =>
            url === `${SANDBOX}/v2/checkout/orders/ORDER-1` && init.method === "PATCH",
          reply: () => ({ body: { id: "ORDER-1", status: "CREATED", purchase_units: [{ amount: { currency_code: "USD", value: "12.34" } }] } }),
        },
      ])

      await service.updatePayment({
        data: sessionData(),
        amount: 12.34 as never,
        currency_code: "usd",
      } as never)

      const patchCall = calls.find((call) => call.method === "PATCH")
      expect(jsonBody(patchCall)).toEqual([
        {
          op: "replace",
          path: "/purchase_units/@reference_id=='default'/amount",
          value: { currency_code: "USD", value: "12.34" },
        },
      ])
    })

    it("reads back and verifies the order after a 204 amount update", async () => {
      const { service, calls } = createService([
        tokenRoute,
        { name: "patch", match: (_url, init) => init.method === "PATCH", reply: () => ({ status: 204, body: null }) },
        { name: "get", match: () => true, reply: () => ({ body: { id: "ORDER-1", status: "CREATED", purchase_units: [{ amount: { currency_code: "USD", value: "12.34" } }] } }) },
      ])
      const result = await service.updatePayment({ data: sessionData(), amount: 12.34, currency_code: "usd" } as never)
      expect(result.data?.status).toBe("CREATED")
      expect(result.data?.amount).toBe("12.34")
      expect(calls.filter((call) => call.method === "GET")).toHaveLength(1)
    })

    it("retrieves the current order data", async () => {
      const { service } = createService([
        tokenRoute,
        {
          name: "get-order",
          match: (url) => url === `${SANDBOX}/v2/checkout/orders/ORDER-1`,
          reply: () => ({ body: completedOrder() }),
        },
      ])

      const result = await service.retrievePayment({ data: sessionData() } as never)
      expect(result.data?.status).toBe("COMPLETED")
    })

    it("keeps session data on delete", async () => {
      const { service, calls } = createService([])
      const data = sessionData({ status: "CREATED" })

      const result = await service.deletePayment({ data } as never)

      expect(result.data).toEqual(data)
      expect(calls).toHaveLength(0)
    })

    it("reports webhooks as not supported until the real Sandbox phase", async () => {
      const { service } = createService([])
      const result = await service.getWebhookActionAndData({} as never)
      expect(result.action).toBe("not_supported")
    })
  })
})
