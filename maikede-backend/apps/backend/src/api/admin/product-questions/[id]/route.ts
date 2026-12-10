import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { REVIEW_MODULE } from "../../../../modules/review"
import type ReviewModuleService from "../../../../modules/review/service"
import { questionAction, questionId } from "../contract"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const id = questionId.safeParse(req.params.id)
  const action = questionAction.safeParse(req.body)
  if (!id.success || !action.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid question moderation request")
  const service = req.scope.resolve<ReviewModuleService>(REVIEW_MODULE)
  const question = await service.moderateQuestion(id.data, action.data)
  res.setHeader("Cache-Control", "no-store")
  res.json({ question })
}
