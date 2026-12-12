import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MEMBER_MARKETING_MODULE } from "../../../modules/member-marketing"
import type MemberMarketingModuleService from "../../../modules/member-marketing/service"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
  const policy = await service.getEffectiveProfilePolicy()
  res.json({ policy })
}
