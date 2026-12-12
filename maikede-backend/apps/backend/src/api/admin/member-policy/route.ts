import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { validateMemberPolicyUpdate } from "../../../lib/customer-tags"
import { MEMBER_MARKETING_MODULE } from "../../../modules/member-marketing"
import type MemberMarketingModuleService from "../../../modules/member-marketing/service"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
  const policy = await service.getEffectiveProfilePolicy()
  res.json({ policy })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
  const current = await service.getEffectiveProfilePolicy()
  const validated = validateMemberPolicyUpdate(req.body, current)
  if ("error" in validated) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, validated.error)
  }
  const saved = await service.saveEffectiveProfilePolicy(validated.value)
  res.status(200).json({ policy: saved })
}
