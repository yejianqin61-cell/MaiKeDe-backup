import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, RefundStatus } from "@medusajs/framework/utils"

const refundCapabilityPattern = /\brf1\.rfi_[A-Za-z0-9_-]{1,80}\.[1-9][0-9]{0,15}\.[a-f0-9]{64}\b/g

export function redactRefundCapabilities(_req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction): void {
  const send = res.send.bind(res)
  res.send = (body) => send(typeof body === "string" && body.includes("rf1.rfi_") ? body.replace(refundCapabilityPattern, "[redacted]") : body)
  next()
}

const orderPaymentFields = [
  "id",
  "payment_collections.id",
  "payment_collections.payments.id",
  "payment_collections.payments.provider_id",
  "payment_collections.payments.currency_code",
  "payment_collections.payments.captures.id",
  "payment_collections.payments.captures.raw_amount",
  "payment_collections.payments.refunds.id",
  "payment_collections.payments.refunds.raw_amount",
  "payment_collections.payments.refunds.status",
]

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function minorUnits(row: Record<string, unknown>): bigint | undefined {
  const value = record(row.raw_amount)?.value
  if (typeof value !== "string" || value.length > 64) return undefined
  const parts = /^(0|[1-9][0-9]{0,15})(?:\.([0-9]{1,2})0*)?$/.exec(value)
  if (!parts) return undefined
  const amount = BigInt(parts[1]) * 100n + BigInt((parts[2] ?? "").padEnd(2, "0"))
  return amount > 0n ? amount : undefined
}

function paypalPaymentIsSettled(payment: Record<string, unknown>): boolean {
  if ((payment.currency_code !== "usd" && payment.currency_code !== "eur") ||
    !Array.isArray(payment.captures) || payment.captures.length !== 1 || !Array.isArray(payment.refunds)) return false

  const capture = record(payment.captures[0])
  const captured = capture && typeof capture.id === "string" && capture.id ? minorUnits(capture) : undefined
  if (captured === undefined) return false

  const seen = new Set<string>()
  let refunded = 0n
  for (const value of payment.refunds) {
    const refund = record(value)
    if (!refund || typeof refund.id !== "string" || !refund.id || seen.has(refund.id)) return false
    seen.add(refund.id)
    if (refund.status === RefundStatus.FAILED) continue
    if (refund.status !== RefundStatus.SUCCEEDED) return false
    const amount = minorUnits(refund)
    if (amount === undefined) return false
    refunded += amount
    if (refunded > captured) return false
  }
  return refunded === captured
}

function orderIsSafeToCancel(order: unknown, orderId: string): boolean {
  const value = record(order)
  if (value?.id !== orderId || !Array.isArray(value.payment_collections)) return false
  for (const collection of value.payment_collections) {
    const payments = record(collection)?.payments
    if (!Array.isArray(payments)) return false
    for (const candidate of payments) {
      const payment = record(candidate)
      if (!payment || typeof payment.provider_id !== "string" || !/^pp_[a-zA-Z0-9_-]+$/.test(payment.provider_id)) return false
      if (payment.provider_id.startsWith("pp_paypal_") && !paypalPaymentIsSettled(payment)) return false
    }
  }
  return true
}

export function denyNativeRefund(_req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction): void {
  next(new MedusaError(MedusaError.Types.NOT_ALLOWED, "Use the managed refund process instead of the native refund action."))
}

export function denyWorkflowMutation(_req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction): void {
  next(new MedusaError(MedusaError.Types.NOT_ALLOWED, "Generic workflow mutations are disabled."))
}

export async function guardPayPalOrderCancellation(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction): Promise<void> {
  const id = req.params.id
  if (typeof id !== "string" || !/^order_[A-Za-z0-9_-]{1,128}$/.test(id)) {
    return next(new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid order identifier."))
  }
  let safe = false
  try {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "order", fields: orderPaymentFields, filters: { id } })
    safe = Array.isArray(data) && data.length === 1 && orderIsSafeToCancel(data[0], id)
  } catch {
    safe = false
  }
  if (!safe) {
    return next(new MedusaError(MedusaError.Types.NOT_ALLOWED, "Order cancellation requires verified settlement of all PayPal payments."))
  }
  next()
}
