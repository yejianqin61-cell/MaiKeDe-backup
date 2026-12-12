import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { reconcileRefundIntentWorkflow } from "../../../../../workflows/reconcile-refund-intent"
import { refundLedger } from "../../../../../workflows/refund-intent"
import { refundActor, refundIntentResponse } from "../../contract"
import type { ReconcileRefundIntentBody } from "../../contract"

export async function POST(req: AuthenticatedMedusaRequest<ReconcileRefundIntentBody>, res: MedusaResponse) {
  const actor_id = refundActor(req)
  const { result } = await reconcileRefundIntentWorkflow(req.scope).run({ input: {
    id: req.params.id, actor_id, refund_id: req.validatedBody.refund_id,
  } })
  const intent = await refundLedger(req.scope).read(result)
  res.json({ intent: refundIntentResponse(intent) })
}
