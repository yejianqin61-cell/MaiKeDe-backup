import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { executeRefundIntentWorkflow } from "../../../../../workflows/execute-refund-intent"
import { refundLedger } from "../../../../../workflows/refund-intent"
import { refundActor, refundIntentResponse } from "../../contract"

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const actor_id = refundActor(req)
  const { result } = await executeRefundIntentWorkflow(req.scope).run({ input: { id: req.params.id, actor_id } })
  const intent = await refundLedger(req.scope).read(result)
  res.json({ intent: refundIntentResponse(intent) })
}
