import type { MedusaContainer, PaymentDTO } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules, RefundStatus } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { refundPaymentWorkflow } from "@medusajs/medusa/core-flows"
import { assertRefundGuardSecret, signRefundAuthorization } from "../lib/refund-authorization"
import type { RefundIntentRecord } from "../modules/refund-safety/service"
import { amountToMinor, refundLedger, verifiedPaymentSnapshot } from "./refund-intent"

const lifetimeMs = 300_000

type ExecuteInput = { id: string; actor_id: string }

export function intentAmount(amountMinor: string): string {
  if (!/^[1-9][0-9]{0,17}$/.test(amountMinor)) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "Invalid stored refund amount.")
  }
  const padded = amountMinor.padStart(3, "0")
  return `${padded.slice(0, -2)}.${padded.slice(-2)}`
}

export function refundTransportKey(intent: RefundIntentRecord): string {
  const secret = process.env.REFUND_GUARD_SECRET
  assertRefundGuardSecret(secret)
  const expires_at = intent.dispatch_expires_at?.getTime()
  if (!expires_at || !intent.attempt_id) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "Refund intent has no fixed dispatch deadline.")
  }
  return signRefundAuthorization({
    intent_id: intent.id, capture_id: intent.capture_id, amount: intentAmount(intent.amount_minor),
    currency_code: intent.currency_code, environment: intent.environment, expires_at,
  }, secret, expires_at - lifetimeMs)
}

function completedReference(payment: PaymentDTO, intentId: string): string | undefined {
  const references = payment.data?.refund_references
  if (!references || typeof references !== "object" || !Object.prototype.hasOwnProperty.call(references, intentId)) return undefined
  const id = (references as Record<string, unknown>)[intentId]
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : undefined
}

export async function nativeRefundReference(container: MedusaContainer, intent: RefundIntentRecord, key: string): Promise<string | undefined> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "refund", fields: ["id", "raw_amount", "status"],
    filters: { payment_id: intent.payment_id, idempotency_key: key },
  })
  if (data.length !== 1) return undefined
  const row = data[0] as { status?: string; raw_amount?: unknown }
  if (row.status !== RefundStatus.SUCCEEDED || amountToMinor(row.raw_amount) !== intent.amount_minor) return undefined
  return completedReference(await container.resolve(Modules.PAYMENT).retrievePayment(intent.payment_id), intent.id)
}

export function verifyIntentPayment(intent: RefundIntentRecord, payment: PaymentDTO): void {
  const snapshot = verifiedPaymentSnapshot(payment)
  const environment = process.env.PAYPAL_ENVIRONMENT ?? "sandbox"
  if (snapshot.payment_id !== intent.payment_id || snapshot.capture_id !== intent.capture_id ||
    snapshot.currency_code !== intent.currency_code || snapshot.environment !== intent.environment ||
    intent.environment !== environment || BigInt(snapshot.captured_minor) < BigInt(intent.amount_minor)) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "Refund intent no longer matches the verified payment.")
  }
}

export async function recoverNativeRefund(container: MedusaContainer, intent: RefundIntentRecord, key: string): Promise<RefundIntentRecord | undefined> {
  const external = await nativeRefundReference(container, intent, key)
  if (!external || !intent.attempt_id) return undefined
  return refundLedger(container).finish({ id: intent.id, attempt_id: intent.attempt_id, external_refund_id: external })
}

async function executeRefundIntent(container: MedusaContainer, input: ExecuteInput): Promise<string> {
  const ledger = refundLedger(container)
  const stored = await ledger.read(input.id)
  if (stored.status === "succeeded" || stored.status === "cancelled") return stored.id
  assertRefundGuardSecret(process.env.REFUND_GUARD_SECRET)
  if (stored.status === "prepared") {
    const payment = await container.resolve(Modules.PAYMENT).retrievePayment(stored.payment_id, { relations: ["captures"] })
    verifyIntentPayment(stored, payment)
  }
  const { claimed, intent } = await ledger.claim(stored.id)
  if (intent.status !== "dispatching" && intent.status !== "unknown") return intent.id
  const key = refundTransportKey(intent)
  if (!claimed) {
    await recoverNativeRefund(container, intent, key)
    return intent.id
  }
  try {
    await refundPaymentWorkflow(container).run({ input: {
      payment_id: intent.payment_id,
      amount: intentAmount(intent.amount_minor),
      idempotency_key: key,
      created_by: input.actor_id,
      note: intent.note ?? undefined,
    } })
    if (await recoverNativeRefund(container, intent, key)) return intent.id
  } catch {
    if (intent.attempt_id) await ledger.markUnknown(intent.id, intent.attempt_id)
    return intent.id
  }
  if (intent.attempt_id) await ledger.markUnknown(intent.id, intent.attempt_id)
  return intent.id
}

const executeRefundIntentStep = createStep<ExecuteInput, string, undefined>("execute-refund-intent", async (input, { container }) => {
  return new StepResponse(await executeRefundIntent(container, input))
})

export const executeRefundIntentWorkflow = createWorkflow<ExecuteInput, string, []>("execute-refund-intent", (input) => {
  return new WorkflowResponse(executeRefundIntentStep(input))
})
