import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { prepareRefundIntentWorkflow, refundLedger } from "../../../workflows/refund-intent"
import { MedusaError } from "@medusajs/framework/utils"
import { refundActor, refundIntentListQuery, refundIntentResponse } from "./contract"
import type { PrepareRefundIntentBody } from "./contract"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  refundActor(req)
  const parsed = refundIntentListQuery.safeParse(req.query)
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid refund intent list query.")
  const { payment_id, limit, offset } = parsed.data
  const [intents, count] = await refundLedger(req.scope).listAndCountRefundIntents(payment_id ? { payment_id } : {}, {
    take: limit, skip: offset, order: { created_at: "DESC", id: "DESC" },
  })
  res.json({ intents: intents.map(refundIntentResponse), count, limit, offset })
}

export async function POST(req: AuthenticatedMedusaRequest<PrepareRefundIntentBody>, res: MedusaResponse) {
  const actor_id = refundActor(req)
  const { result } = await prepareRefundIntentWorkflow(req.scope).run({ input: { ...req.validatedBody, actor_id } })
  const intent = await refundLedger(req.scope).read(result)
  res.status(200).json({ intent: refundIntentResponse(intent) })
}
