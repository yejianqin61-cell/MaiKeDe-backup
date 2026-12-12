import type { MedusaContainer, PaymentDTO } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { REFUND_SAFETY_MODULE } from "../modules/refund-safety"
import type RefundSafetyModuleService from "../modules/refund-safety/service"

type PrepareInput = { payment_id: string; business_key: string; amount: string; note?: string; actor_id: string }

export function amountToMinor(value: unknown): string {
  const amount = value && typeof value === "object" && "value" in value ? value.value : value
  const parts = typeof amount === "string" && amount.length <= 64 ? /^(0|[1-9][0-9]{0,15})(?:\.([0-9]{1,2})0*)?$/.exec(amount) : null
  if (!parts) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Refund amount must be an exact USD or EUR value.")
  const minor = BigInt(parts[1]) * 100n + BigInt((parts[2] ?? "").padEnd(2, "0"))
  if (minor <= 0n) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Refund amount must be positive.")
  return minor.toString()
}

export function verifiedPaymentSnapshot(payment: PaymentDTO) {
  const data = payment.data
  if (!payment.provider_id.startsWith("pp_paypal_") || !payment.captured_at || payment.canceled_at ||
    !Array.isArray(payment.captures) || payment.captures.length !== 1 ||
    data?.contract_version !== 2 || data.refund_policy_version !== 1 || data.capture_verified !== true || data.status !== "COMPLETED" ||
    typeof data.capture_id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(data.capture_id) ||
    (data.environment !== "sandbox" && data.environment !== "live") ||
    (payment.currency_code !== "usd" && payment.currency_code !== "eur") || data.currency_code !== payment.currency_code) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only verified PayPal captures are eligible for a managed refund.")
  }
  const captured_minor = amountToMinor(payment.captures[0]?.raw_amount)
  if (captured_minor !== amountToMinor(data.amount)) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "The verified PayPal amount does not match the recorded capture.")
  }
  return {
    payment_id: payment.id, capture_id: data.capture_id, captured_minor,
    currency_code: payment.currency_code, environment: data.environment,
  } as const
}

export function refundLedger(container: MedusaContainer) {
  return container.resolve<RefundSafetyModuleService>(REFUND_SAFETY_MODULE)
}

const prepareRefundIntentStep = createStep<PrepareInput, string, undefined>("prepare-refund-intent", async (input, { container }) => {
  const payments = container.resolve(Modules.PAYMENT)
  const payment = await payments.retrievePayment(input.payment_id, { relations: ["captures"] })
  const snapshot = verifiedPaymentSnapshot(payment)
  const nativeRefunds = await payments.listRefunds({ payment_id: payment.id }, { select: ["id"], take: 1, withDeleted: true })
  const intent = await refundLedger(container).prepare({
    ...snapshot,
    business_key: input.business_key,
    amount_minor: amountToMinor(input.amount),
    native_refund_count: nativeRefunds.length,
    note: input.note,
    created_by: input.actor_id,
  })
  return new StepResponse(intent.id)
})

export const prepareRefundIntentWorkflow = createWorkflow<PrepareInput, string, []>("prepare-refund-intent", (input) => {
  return new WorkflowResponse(prepareRefundIntentStep(input))
})
