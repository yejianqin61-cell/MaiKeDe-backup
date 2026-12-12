import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { validateCouponCreatePayload } from "../../../lib/coupon-engine"
import { MEMBER_MARKETING_MODULE } from "../../../modules/member-marketing"
import type MemberMarketingModuleService from "../../../modules/member-marketing/service"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
  const coupons = await service.listCouponRules({}, { take: 100, order: { created_at: "DESC" } })
  res.json({ coupons, count: coupons.length })
}

const creatingCodes = new Set<string>()

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const validated = validateCouponCreatePayload(req.body)
  if ("error" in validated) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, validated.error)
  }
  const code = validated.value.code
  if (creatingCodes.has(code)) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "Coupon code already exists")
  }
  creatingCodes.add(code)
  try {
    const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
    const existing = await service.listCouponRules({ code }, { take: 1 })
    if (existing.length > 0) {
      throw new MedusaError(MedusaError.Types.CONFLICT, "Coupon code already exists")
    }
    const coupon = await service.createCouponRules({
      ...validated.value,
      redeemed_count: 0,
    } as never)
    res.status(201).json({ coupon })
  } finally {
    creatingCodes.delete(code)
  }
}
