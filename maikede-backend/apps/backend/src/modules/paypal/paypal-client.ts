import { MedusaError } from "@medusajs/framework/utils"
import { PayPalProviderOptions } from "./types"

const SANDBOX_BASE_URL = "https://api-m.sandbox.paypal.com"
const LIVE_BASE_URL = "https://api-m.paypal.com"

/**
 * Minimal shapes of the PayPal REST Orders v2 responses this provider relies
 * on. Unknown fields are preserved as-is; nothing sensitive is ever stored.
 */
export interface PayPalOrder {
  id: string
  status:
    | "CREATED"
    | "SAVED"
    | "APPROVED"
    | "VOIDED"
    | "COMPLETED"
    | "PAYER_ACTION_REQUIRED"
    | (string & {})
  purchase_units?: {
    amount?: { currency_code?: string; value?: string }
    payments?: {
      captures?: { id: string; status?: string; amount?: { currency_code?: string; value?: string } }[]
      refunds?: { id: string; status?: string }[]
    }
  }[]
  links?: { href: string; rel: string; method: string }[]
  [key: string]: unknown
}

export interface PayPalTokenResponse {
  access_token: string
  expires_in: number
}

export class PayPalApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "PayPalApiError"
    this.status = status
  }
}

/**
 * Thin HTTP client for the PayPal REST API (Orders v2 + OAuth2 client
 * credentials). Credentials are read from the provider options (env vars via
 * medusa-config.ts), never from the database, and are only sent to PayPal's
 * token endpoint as a Basic auth header.
 */
export class PayPalRestClient {
  protected readonly options: PayPalProviderOptions
  protected readonly fetchImpl: typeof fetch
  protected tokenCache?: { token: string; expires_at: number }
  protected tokenRequest?: Promise<string>
  protected readonly requestTimeoutMs: number

  constructor(options: PayPalProviderOptions) {
    this.options = options ?? {}
    const timeout = this.options.request_timeout_ms ?? 10000
    if (!Number.isSafeInteger(timeout) || timeout < 10 || timeout > 60000) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "PayPal request timeout must be an integer between 10 and 60000 ms.")
    }
    this.requestTimeoutMs = timeout
    this.fetchImpl = this.options.fetch_impl ?? fetch.bind(globalThis)
  }

  hasCredentials(): boolean {
    return Boolean(this.options.client_id && this.options.client_secret)
  }

  get baseUrl(): string {
    return this.options.environment === "live" ? LIVE_BASE_URL : SANDBOX_BASE_URL
  }

  get environment(): "sandbox" | "live" {
    return this.options.environment === "live" ? "live" : "sandbox"
  }

  protected assertCredentials(): void {
    if (!this.hasCredentials()) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "PayPal payment provider is not configured: set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in apps/backend/.env (see .env.template). Other providers such as pp_system_default are unaffected."
      )
    }
  }

  protected async fetchBody(url: string, init: RequestInit): Promise<{ response: Response; body: unknown }> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let timedOut = false
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        controller.abort()
        reject(new PayPalApiError("PayPal request timed out; its outcome may be unknown.", 0))
      }, this.requestTimeoutMs)
    })
    const operation = (async () => {
      const response = await this.fetchImpl(url, { ...init, redirect: "error", signal: controller.signal })
      const body = await this.parseBody(response)
      return { response, body }
    })()
    try {
      return await Promise.race([operation, deadline])
    } catch (error) {
      if (timedOut) {
        throw new PayPalApiError("PayPal request timed out; its outcome may be unknown.", 0)
      }
      if (error instanceof PayPalApiError) {
        throw error
      }
      throw new PayPalApiError("PayPal network request failed before a verified response.", 0)
    } finally {
      clearTimeout(timer)
    }
  }

  protected async getAccessToken(): Promise<string> {
    this.assertCredentials()
    const now = Date.now()
    if (this.tokenCache && this.tokenCache.expires_at > now) {
      return this.tokenCache.token
    }
    if (!this.tokenRequest) {
      this.tokenRequest = this.fetchAccessToken().finally(() => { this.tokenRequest = undefined })
    }
    return this.tokenRequest
  }

  protected async fetchAccessToken(): Promise<string> {
    const now = Date.now()
    const basic = Buffer.from(
      `${this.options.client_id}:${this.options.client_secret}`
    ).toString("base64")
    const { response: res, body } = await this.fetchBody(`${this.baseUrl}/v1/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    })
    if (!res.ok) {
      throw new PayPalApiError(
        `PayPal OAuth token request failed with status ${res.status}`,
        res.status
      )
    }
    const token = (body as PayPalTokenResponse)?.access_token
    const expiresIn = Number((body as PayPalTokenResponse)?.expires_in ?? 0)
    if (typeof token !== "string" || !token.trim() || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new PayPalApiError("PayPal OAuth token response was invalid.", res.status)
    }
    // Refresh one minute before PayPal's stated expiry.
    this.tokenCache = {
      token,
      expires_at: now + Math.max(0, expiresIn - 60) * 1000,
    }
    return token
  }

  protected async parseBody(res: Response): Promise<unknown> {
    if (res.status === 204) {
      return null
    }
    const text = await res.text()
    if (!text) {
      return null
    }
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }

  protected async request(method: string, path: string, body?: unknown, requestId?: string, refundExpiresAt?: number): Promise<any> {
    if (method === "POST" && (typeof requestId !== "string" || !/^[a-f0-9]{38}$/.test(requestId))) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "PayPal POST requires an idempotency request ID.")
    }
    const token = await this.getAccessToken()
    if (refundExpiresAt !== undefined && (!Number.isSafeInteger(refundExpiresAt) || refundExpiresAt <= Date.now())) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "PayPal refund authorization expired before dispatch.")
    }
    const { response: res, body: parsed } = await this.fetchBody(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(requestId ? { "PayPal-Request-Id": requestId } : {}),
        ...(refundExpiresAt !== undefined ? { Prefer: "return=representation" } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok) {
      throw new PayPalApiError(
        `PayPal API request failed with status ${res.status}`,
        res.status
      )
    }
    return parsed
  }

  async createOrder(input: {
    amount_value: string
    currency_code: string
    reference_id?: string
    custom_id?: string
    description?: string
    request_id?: string
  }): Promise<PayPalOrder> {
    const payload: Record<string, unknown> = {
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: input.reference_id ?? "default",
          amount: {
            currency_code: input.currency_code.toUpperCase(),
            value: input.amount_value,
          },
          ...(input.custom_id ? { custom_id: input.custom_id } : {}),
          ...(input.description ? { description: input.description } : {}),
        },
      ],
    }
    if (this.options.return_url || this.options.cancel_url) {
      payload.application_context = {
        ...(this.options.return_url ? { return_url: this.options.return_url } : {}),
        ...(this.options.cancel_url ? { cancel_url: this.options.cancel_url } : {}),
      }
    }
    return this.request("POST", "/v2/checkout/orders", payload, input.request_id)
  }

  async getOrder(orderId: string): Promise<PayPalOrder> {
    return this.request("GET", `/v2/checkout/orders/${encodeURIComponent(orderId)}`)
  }

  async captureOrder(orderId: string, requestId?: string): Promise<PayPalOrder> {
    return this.request("POST", `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, undefined, requestId)
  }

  async cancelOrder(orderId: string, requestId?: string): Promise<PayPalOrder | null> {
    return this.request("POST", `/v2/checkout/orders/${encodeURIComponent(orderId)}/cancel`, undefined, requestId)
  }

  async patchOrder(orderId: string, patches: unknown[]): Promise<PayPalOrder | null> {
    return this.request(
      "PATCH",
      `/v2/checkout/orders/${encodeURIComponent(orderId)}`,
      patches
    )
  }

  async getVerifiedRefund(input: {
    refund_id: string
    intent_id: string
    capture_id: string
    amount_value: string
    currency_code: string
  }): Promise<{ id: string }> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.refund_id) || !/^[A-Za-z0-9_-]{1,128}$/.test(input.capture_id)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid PayPal refund evidence identifier.")
    }
    const refund: unknown = await this.request("GET", `/v2/payments/refunds/${encodeURIComponent(input.refund_id)}`)
    const evidence = refund as {
      id?: unknown; status?: unknown; invoice_id?: unknown; amount?: { value?: unknown; currency_code?: unknown };
      links?: { rel?: unknown; href?: unknown }[]
    } | null
    const parent = `${this.baseUrl}/v2/payments/captures/${encodeURIComponent(input.capture_id)}`
    const parents = Array.isArray(evidence?.links) ? evidence.links.filter((link) => link?.rel === "up") : []
    if (evidence?.id !== input.refund_id || evidence.status !== "COMPLETED" || evidence.invoice_id !== input.intent_id ||
      evidence.amount?.currency_code !== input.currency_code.toUpperCase() || evidence.amount?.value !== input.amount_value ||
      parents.length !== 1 || parents[0].href !== parent) {
      throw new MedusaError(MedusaError.Types.CONFLICT, "PayPal refund evidence does not match the original intent.")
    }
    return { id: input.refund_id }
  }

  async refundCapture(input: {
    capture_id: string
    amount_value: string
    currency_code: string
    intent_id: string
    expires_at: number
    request_id?: string
  }): Promise<{ id?: string; status?: string; amount?: { currency_code?: string; value?: string } } & Record<string, unknown>> {
    return this.request(
      "POST",
      `/v2/payments/captures/${encodeURIComponent(input.capture_id)}/refund`,
      {
        amount: {
          currency_code: input.currency_code.toUpperCase(),
          value: input.amount_value,
        },
        invoice_id: input.intent_id,
      },
      input.request_id,
      input.expires_at
    )
  }
}
