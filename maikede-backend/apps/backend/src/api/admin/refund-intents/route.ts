import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { prepareRefundIntentWorkflow, refundLedger } from "../../../workflows/refund-intent"
import { refundActor, refundIntentResponse } from "./contract"
import type { PrepareRefundIntentBody } from "./contract"

export async function POST(req: AuthenticatedMedusaRequest<PrepareRefundIntentBody>, res: MedusaResponse) {
  const actor_id = refundActor(req)
  const { result } = await prepareRefundIntentWorkflow(req.scope).run({ input: { ...req.validatedBody, actor_id } })
  const intent = await refundLedger(req.scope).read(result)
  res.status(200).json({ intent: refundIntentResponse(intent) })
}
