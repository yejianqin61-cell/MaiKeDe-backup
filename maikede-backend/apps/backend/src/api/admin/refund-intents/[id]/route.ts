import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { refundLedger } from "../../../../workflows/refund-intent"
import { refundActor, refundIntentResponse } from "../contract"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  refundActor(req)
  const intent = await refundLedger(req.scope).read(req.params.id)
  res.json({ intent: refundIntentResponse(intent) })
}
