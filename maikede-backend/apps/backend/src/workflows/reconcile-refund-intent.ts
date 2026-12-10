import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { refundPaymentWorkflow } from "@medusajs/medusa/core-flows"
import { refundReadOnly } from "../lib/refund-read-only"
import { PayPalRestClient } from "../modules/paypal/paypal-client"
import { intentAmount, recoverNativeRefund, refundTransportKey, verifyIntentPayment } from "./execute-refund-intent"
import { amountToMinor, refundLedger } from "./refund-intent"

type ReconcileInput = { id: string; refund_id: string; actor_id: string }

let gateway: PayPalRestClient | undefined

function paypalGateway() {
  gateway ??= new PayPalRestClient({
    client_id: process.env.PAYPAL_CLIENT_ID,
    client_secret: process.env.PAYPAL_CLIENT_SECRET,
    environment: process.env.PAYPAL_ENVIRONMENT,
  })
  return gateway
}

async function reconcileRefundIntent(container: MedusaContainer, input: ReconcileInput): Promise<string> {
  const ledger = refundLedger(container)
  let intent = await ledger.read(input.id)
  if (intent.status === "succeeded" || intent.status === "cancelled") return intent.id
  if (!intent.attempt_id || (intent.status !== "dispatching" && intent.status !== "unknown")) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "Refund intent has not been dispatched.")
  }
  const key = refundTransportKey(intent)
  if (await recoverNativeRefund(container, intent, key)) return intent.id
  if (intent.status === "dispatching") {
    if (!intent.dispatch_expires_at || intent.dispatch_expires_at.getTime() > Date.now()) return intent.id
    intent = await ledger.markUnknown(intent.id, intent.attempt_id)
    if (intent.status === "succeeded") return intent.id
  }
  if (intent.external_refund_id && intent.external_refund_id !== input.refund_id) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "Refund intent already has different verified evidence.")
  }

  const payments = container.resolve(Modules.PAYMENT)
  const matches = await payments.listRefunds({ payment_id: intent.payment_id, ...{ idempotency_key: key } }, { take: 2, withDeleted: true })
  if (matches.length !== 1 || matches[0].idempotency_key !== key || amountToMinor(matches[0].raw_amount) !== intent.amount_minor) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "The original native refund attempt could not be verified.")
  }
  const payment = await payments.retrievePayment(intent.payment_id, { relations: ["captures"] })
  verifyIntentPayment(intent, payment)
  try {
    await paypalGateway().getVerifiedRefund({
      refund_id: input.refund_id, intent_id: intent.id, capture_id: intent.capture_id,
      amount_value: intentAmount(intent.amount_minor), currency_code: intent.currency_code,
    })
  } catch {
    throw new MedusaError(MedusaError.Types.CONFLICT, "PayPal refund evidence could not be verified; the amount stays reserved.")
  }
  if (!intent.attempt_id) throw new MedusaError(MedusaError.Types.CONFLICT, "Refund attempt is missing.")
  const bound = await ledger.bindVerifiedEvidence({ id: intent.id, attempt_id: intent.attempt_id, external_refund_id: input.refund_id })
  if (bound.status === "succeeded") return bound.id
  const previous = payment.data?.refund_reconciliation
  const recoveryUpdate = {
    id: payment.id,
    data: {
      ...payment.data,
      refund_reconciliation: { ...(previous && typeof previous === "object" ? previous : {}), [intent.id]: input.refund_id },
    },
  }
  await payments.updatePayment(recoveryUpdate)
  try {
    await refundReadOnly.run({ intent_id: intent.id, refund_id: input.refund_id }, () => refundPaymentWorkflow(container).run({ input: {
      payment_id: intent.payment_id, amount: intentAmount(intent.amount_minor), idempotency_key: key,
      created_by: input.actor_id, note: intent.note ?? undefined,
    } }))
    await recoverNativeRefund(container, intent, key)
  } catch {
    return intent.id
  }
  return intent.id
}

const reconcileRefundIntentStep = createStep<ReconcileInput, string, undefined>("reconcile-refund-intent", async (input, { container }) => {
  return new StepResponse(await reconcileRefundIntent(container, input))
})

export const reconcileRefundIntentWorkflow = createWorkflow<ReconcileInput, string, []>("reconcile-refund-intent", (input) => {
  return new WorkflowResponse(reconcileRefundIntentStep(input))
})
