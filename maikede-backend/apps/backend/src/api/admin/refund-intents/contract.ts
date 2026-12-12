import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import type { RefundIntentRecord } from "../../../modules/refund-safety/service"

export const prepareRefundIntentBody = z.strictObject({
  payment_id: z.string().regex(/^pay_[A-Za-z0-9_-]{1,128}$/),
  business_key: z.string().uuid(),
  amount: z.string().regex(/^(?:0|[1-9][0-9]{0,15})\.[0-9]{2}$/).refine((amount) => amount !== "0.00"),
  note: z.string().trim().max(500).optional(),
})

export const refundIntentListQuery = z.strictObject({
  payment_id: z.string().regex(/^pay_[A-Za-z0-9_-]{1,128}$/).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  offset: z.coerce.number().int().min(0).max(1000).default(0),
})

export const emptyRefundIntentBody = z.strictObject({})
export const reconcileRefundIntentBody = z.strictObject({ refund_id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/) })
export type ReconcileRefundIntentBody = z.infer<typeof reconcileRefundIntentBody>

export type PrepareRefundIntentBody = z.infer<typeof prepareRefundIntentBody>

export function refundActor(req: AuthenticatedMedusaRequest): string {
  const { actor_id, actor_type, auth_identity_id } = req.auth_context ?? {}
  if (actor_type !== "user" || !auth_identity_id || !actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Managed refunds require an authenticated admin user.")
  }
  return actor_id
}

export function refundIntentResponse(intent: Pick<RefundIntentRecord, "id" | "payment_id" | "amount_minor" | "currency_code" | "status" | "created_at" | "updated_at" | "note" | "external_refund_id" | "dispatch_expires_at">) {
  const { id, payment_id, amount_minor, currency_code, status, created_at, updated_at, note, external_refund_id, dispatch_expires_at } = intent
  return { id, payment_id, amount_minor, currency_code, status, created_at, updated_at, note, external_refund_id, dispatch_expires_at }
}
