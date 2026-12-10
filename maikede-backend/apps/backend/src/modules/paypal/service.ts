import { createHash } from "node:crypto"
import {
  AbstractPaymentProvider,
  BigNumber,
  MedusaError,
} from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import { PayPalApiError, PayPalOrder, PayPalRestClient } from "./paypal-client"
import { PayPalProviderOptions } from "./types"
import { assertRefundGuardSecret, verifyRefundAuthorization } from "../../lib/refund-authorization"
import { refundReadOnly } from "../../lib/refund-read-only"

type InjectedDependencies = {
  logger?: Logger
}

export function toMajorUnitString(amount: unknown, currencyCode = "usd"): string {
  if (typeof currencyCode !== "string" || !["usd", "eur"].includes(currencyCode.toLowerCase())) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "PayPal currency is not enabled; use USD or EUR.")
  }
  try {
    const value = new BigNumber(amount as never).bigNumber
    if (!value || !value.isFinite() || value.lte(0) || (value.decimalPlaces() ?? 3) > 2) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid PayPal amount")
    }
    return value.toFixed(2)
  } catch {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "PayPal amount must be positive, finite and have at most two decimal places.")
  }
}

/**
 * PayPal Sandbox payment provider for Medusa v2 (backend-03).
 *
 * Thin wrapper over the PayPal REST Orders v2 API implementing the official
 * Payment Module Provider interface. Design constraints (docs/tasks/phase-a/
 * backend-03-paypal-sandbox.md, proposal §06):
 * - never stores card numbers or PayPal account passwords; only PayPal order/
 *   capture ids and public status data live in the payment session `data`.
 * - credentials come exclusively from environment variables and are never
 *   committed; without them the app boots normally and only sessions created
 *   against this provider fail fast with a clear error.
 * - refunds go back through the original capture (原路返回).
 */
export class PayPalPaymentProviderService extends AbstractPaymentProvider<PayPalProviderOptions> {
  static identifier = "paypal"

  protected logger_: Logger
  protected options_: PayPalProviderOptions
  protected client_: PayPalRestClient

  constructor(container: InjectedDependencies, options: PayPalProviderOptions = {}) {
    super(container as unknown as Record<string, unknown>, options)
    this.logger_ = (container?.logger ?? console) as Logger
    this.options_ = options ?? {}
    this.client_ = new PayPalRestClient(this.options_)
    if (!this.client_.hasCredentials()) {
      this.logger_.warn(
        "[paypal] No PAYPAL_CLIENT_ID/PAYPAL_CLIENT_SECRET configured. Provider pp_paypal_sandbox is registered, but sessions created with it fail with a clear error until credentials are set. pp_system_default is unaffected."
      )
    }
  }

  static validateOptions(options: PayPalProviderOptions): void {
    if (options.request_timeout_ms !== undefined && (!Number.isSafeInteger(options.request_timeout_ms) || options.request_timeout_ms < 10 || options.request_timeout_ms > 60000)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "PayPal request timeout must be an integer between 10 and 60000 ms.")
    }
    // Credentials may legitimately be absent (sandbox pre-integration / CI
    // without secrets) — only malformed values are rejected here.
    if (
      options.environment &&
      options.environment !== "sandbox" &&
      options.environment !== "live"
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `PayPal provider option environment must be "sandbox" or "live", got "${options.environment}".`
      )
    }
  }

  protected requireOrderId(data: Record<string, unknown> | undefined, action: string): string {
    const orderId = data?.id
    if (typeof orderId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `PayPal ${action}: payment data does not contain the PayPal order id.`
      )
    }
    return orderId
  }

  protected requestId(action: string, key: unknown): string {
    if (typeof key !== "string" || !key.trim() || key.length > 512) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "PayPal requires a valid idempotency business key.")
    }
    return createHash("sha256").update(JSON.stringify([action, key])).digest("hex").slice(0, 38)
  }

  protected requireRefundGuard(): void {
    try {
      assertRefundGuardSecret(this.options_.refund_guard_secret)
    } catch {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "PayPal refund guard configuration is missing or invalid.")
    }
  }

  protected requireContract(data: Record<string, unknown>): void {
    if (data.contract_version !== 2) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "PayPal legacy amount contract: recreate an unpaid session or reconcile an existing transaction before continuing.")
    }
    toMajorUnitString(data.amount, typeof data.currency_code === "string" ? data.currency_code : "")
  }

  protected matchesAmount(amount: { currency_code?: string; value?: string } | undefined, data: Record<string, unknown>): boolean {
    try {
      return typeof amount?.value === "string" && typeof amount.currency_code === "string" &&
        amount.currency_code.toLowerCase() === data.currency_code &&
        toMajorUnitString(amount.value, amount.currency_code) === toMajorUnitString(data.amount, data.currency_code as string)
    } catch {
      return false
    }
  }

  protected matchesOrder(order: PayPalOrder, data: Record<string, unknown>): boolean {
    return data.contract_version === 2 && order?.id === data.id &&
      Array.isArray(order?.purchase_units) && order.purchase_units.length === 1 &&
      this.matchesAmount(order.purchase_units[0]?.amount, data)
  }

  protected verifiedCapture(order: PayPalOrder, data: Record<string, unknown>) {
    if (!this.matchesOrder(order, data) || order.status !== "COMPLETED") {
      return undefined
    }
    const captures = order.purchase_units?.[0]?.payments?.captures
    if (!Array.isArray(captures) || captures.length !== 1) {
      return undefined
    }
    const capture = captures[0]
    return typeof capture?.id === "string" && capture.id.length > 0 &&
      capture.status === "COMPLETED" && this.matchesAmount(capture.amount, data)
      ? capture
      : undefined
  }

  protected orderToData(order: PayPalOrder, previous: Record<string, unknown> = {}): Record<string, unknown> {
    const capture = this.verifiedCapture(order, previous)
    const approveUrl = Array.isArray(order?.links) ? order.links.find((link) => link?.rel === "approve")?.href : undefined
    return {
      ...previous,
      id: previous.id ?? order?.id,
      status: typeof order?.status === "string" ? order.status : "UNKNOWN",
      capture_id: capture?.id ?? null,
      capture_verified: !!capture,
      approve_url: approveUrl ?? null,
    }
  }

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const currencyCode = typeof input.currency_code === "string" ? input.currency_code.toLowerCase() : ""
    const amountValue = toMajorUnitString(input.amount, currencyCode)

    this.requireRefundGuard()
    const order = await this.client_.createOrder({
      amount_value: amountValue,
      currency_code: currencyCode,
      request_id: this.requestId("create", input.context?.idempotency_key),
    })
    const approveUrl = order.links?.find((link) => link.rel === "approve")?.href

    return {
      id: order.id,
      data: {
        id: order.id,
        status: order.status,
        approve_url: approveUrl ?? null,
        capture_id: null,
        capture_verified: false,
        refund_ids: [],
        last_refund_id: null,
        amount: amountValue,
        currency_code: currencyCode,
        environment: this.client_.environment,
        contract_version: 2,
        refund_policy_version: 1,
        refund_references: {},
        refund_reconciliation: {},
      },
    }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const previous = (input.data ?? {}) as Record<string, unknown>
    const orderId = this.requireOrderId(previous, "authorize")
    this.requireContract(previous)
    let order = await this.client_.getOrder(orderId)
    if (!order || order.id !== orderId) {
      return { status: "error", data: this.orderToData(order, previous) }
    }
    if (order.status === "APPROVED") {
      if (!this.matchesOrder(order, previous)) {
        return { status: "error", data: this.orderToData(order, previous) }
      }
      this.requireRefundGuard()
      order = await this.client_.captureOrder(orderId, this.requestId("capture", orderId))
    }
    const data = this.orderToData(order, previous)
    if (this.verifiedCapture(order, previous)) {
      return { status: "captured", data }
    }
    if (order?.status === "VOIDED") {
      return { status: "canceled", data }
    }
    if (["CREATED", "SAVED", "PAYER_ACTION_REQUIRED"].includes(order?.status)) {
      return { status: "pending", data }
    }
    return { status: "error", data }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const data = (input.data ?? {}) as Record<string, unknown>
    const orderId = this.requireOrderId(data, "capture")
    this.requireContract(data)
    if (typeof data.capture_id === "string" && data.capture_id && data.capture_verified === true && data.status === "COMPLETED") {
      return { data }
    }
    let order = await this.client_.getOrder(orderId)
    if (!this.matchesOrder(order, data)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "PayPal order does not match the expected payment.")
    }
    if (order.status === "APPROVED") {
      this.requireRefundGuard()
      order = await this.client_.captureOrder(orderId, this.requestId("capture", orderId))
    }
    if (!this.verifiedCapture(order, data)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "PayPal capture is not completed or cannot be verified.")
    }
    return { data: this.orderToData(order, data) }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const data = (input.data ?? {}) as Record<string, unknown>
    this.requireContract(data)
    const captureId = data.capture_id as string | undefined
    if (typeof captureId !== "string" || !captureId.trim() || data.capture_verified !== true || data.status !== "COMPLETED") {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "PayPal refund: payment data does not contain the PayPal capture id (payment was never captured)."
      )
    }
    const currencyCode = (data.currency_code as string | undefined) ?? ""
    if (!currencyCode) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "PayPal refund: payment data does not contain the original currency code."
      )
    }

    const amountValue = toMajorUnitString(input.amount, currencyCode)
    this.requireRefundGuard()
    if (data.refund_policy_version !== 1 || data.environment !== this.client_.environment) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "PayPal refund authorization requires a current policy and matching environment.")
    }
    const authorization = input.context?.idempotency_key
    const now = Date.now()
    let claims: ReturnType<typeof verifyRefundAuthorization>
    try {
      claims = verifyRefundAuthorization(authorization, {
        capture_id: captureId,
        amount: amountValue,
        currency_code: currencyCode,
        environment: this.client_.environment,
      }, this.options_.refund_guard_secret, { now, allowExpiredForRead: true })
    } catch {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "PayPal requires valid signed refund authorization.")
    }
    const target = { capture_id: captureId, amount_value: amountValue, currency_code: currencyCode, intent_id: claims.intent_id }
    const reconciliation = data.refund_reconciliation
    const recovery = refundReadOnly.getStore()
    const hasMapping = !!reconciliation && typeof reconciliation === "object" && Object.prototype.hasOwnProperty.call(reconciliation, claims.intent_id)
    let refundId: string
    if (recovery || hasMapping) {
      const mapped = hasMapping ? (reconciliation as Record<string, unknown>)[claims.intent_id] : recovery?.refund_id
      if (typeof mapped !== "string" || (recovery && (recovery.intent_id !== claims.intent_id || recovery.refund_id !== mapped))) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid PayPal refund reconciliation mapping.")
      }
      refundId = (await this.client_.getVerifiedRefund({ ...target, refund_id: mapped })).id
    } else {
      if (claims.expires_at <= now) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "PayPal refund authorization expired.")
      const refund = await this.client_.refundCapture({
        ...target,
        expires_at: claims.expires_at,
        request_id: this.requestId(`refund:${captureId}`, authorization),
      })
      if (typeof refund?.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(refund.id) || refund.status !== "COMPLETED" ||
        !this.matchesAmount(refund.amount, { amount: amountValue, currency_code: currencyCode })) {
        throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "PayPal refund is not completed or its amount cannot be verified; reconcile without resending the refund.")
      }
      refundId = refund.id
    }

    const previousRefundIds = Array.isArray(data.refund_ids) ? data.refund_ids.filter((value) => typeof value === "string") : []
    const references = data.refund_references
    return {
      data: {
        ...data,
        last_refund_id: refundId,
        refund_ids: [...new Set([...previousRefundIds, refundId])],
        refund_references: { ...(references && typeof references === "object" ? references : {}), [claims.intent_id]: refundId },
      },
    }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    const data = (input.data ?? {}) as Record<string, unknown>
    const orderId = this.requireOrderId(data, "cancel")
    this.requireContract(data)
    if (data.status === "COMPLETED" || data.capture_id || data.capture_verified) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "PayPal captured payments must use refund instead of cancellation.")
    }

    const canceled = await this.client_.cancelOrder(orderId, this.requestId("cancel", orderId))
    return {
      data: {
        ...data,
        status: canceled?.status ?? "VOIDED",
      },
    }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    const previous = (input.data ?? {}) as Record<string, unknown>
    const orderId = this.requireOrderId(previous, "retrieve")
    const order = await this.client_.getOrder(orderId)
    return { data: this.orderToData(order, previous) }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const data = (input.data ?? {}) as Record<string, unknown>
    const orderId = this.requireOrderId(data, "update")
    this.requireContract(data)

    const currencyCode = typeof input.currency_code === "string" ? input.currency_code.toUpperCase() : ""
    const amountValue = toMajorUnitString(input.amount, currencyCode)

    const patched = await this.client_.patchOrder(orderId, [
      {
        op: "replace",
        path: "/purchase_units/@reference_id=='default'/amount",
        value: { currency_code: currencyCode, value: amountValue },
      },
    ])

    const expected = { ...data, amount: amountValue, currency_code: currencyCode.toLowerCase() }
    const order = patched ?? await this.client_.getOrder(orderId)
    if (!this.matchesOrder(order, expected)) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "PayPal amount update could not be verified.")
    }
    return { data: this.orderToData(order, expected) }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    // PayPal orders that were never approved simply expire; nothing to delete.
    return { data: (input.data ?? {}) as Record<string, unknown> }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const data = (input.data ?? {}) as Record<string, unknown>
    if (!this.client_.hasCredentials()) {
      return { status: "error" }
    }
    const orderId = data.id as string | undefined
    if (!orderId) {
      return { status: "error" }
    }

    try {
      this.requireContract(data)
      const order = await this.client_.getOrder(orderId)
      if (order?.id !== orderId) {
        return { status: "error" }
      }
      switch (order.status) {
        case "APPROVED":
          return { status: this.matchesOrder(order, data) ? "pending" : "error" }
        case "COMPLETED":
          return { status: this.verifiedCapture(order, data) ? "captured" : "error" }
        case "VOIDED":
          return { status: "canceled" }
        case "CREATED":
        case "SAVED":
        case "PAYER_ACTION_REQUIRED":
          return { status: "pending" }
        default:
          return { status: "error" }
      }
    } catch (error) {
      const message =
        error instanceof PayPalApiError
          ? `status ${error.status}`
          : "verification failed"
      this.logger_.warn(`[paypal] getPaymentStatus failed for order ${orderId}: ${message}`)
      return { status: "error" }
    }
  }

  async getWebhookActionAndData(
    _payload: ProviderWebhookPayload["payload"]
  ): Promise<WebhookActionResult> {
    // backend-03 pre-integration: PayPal webhooks (CHECKOUT.ORDER.APPROVED,
    // PAYMENT.CAPTURE.*) carry no Medusa session id, so correlating them to
    // payment sessions needs a custom_id <-> session mapping pass that is
    // deferred until the real Sandbox credentials arrive (see README
    // checklist). Admin-side capture/refund plus the redirect-approval flow
    // cover the Phase A validation points without webhooks.
    return { action: "not_supported" }
  }
}

export default PayPalPaymentProviderService
