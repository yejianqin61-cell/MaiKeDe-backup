import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { MEMBER_MARKETING_MODULE } from "../../../../modules/member-marketing"
import type MemberMarketingModuleService from "../../../../modules/member-marketing/service"

const RULE_ID_RE = /^trec_[A-Za-z0-9]{1,64}$/

export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const id = req.params.id
  if (typeof id !== "string" || !RULE_ID_RE.test(id)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid recommendation rule ID")
  }
  const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
  const [existing] = await service.listTagRecommendationRules({ id }, { take: 1 })
  if (!existing) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Recommendation rule not found")
  }
  await service.deleteTagRecommendationRules(id)
  res.status(200).json({ id, deleted: true })
}
