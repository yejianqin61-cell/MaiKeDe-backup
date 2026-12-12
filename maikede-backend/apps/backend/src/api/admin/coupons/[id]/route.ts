import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { MEMBER_MARKETING_MODULE } from "../../../../modules/member-marketing"
import type MemberMarketingModuleService from "../../../../modules/member-marketing/service"

const COUPON_ID_RE = /^cpn_[A-Za-z0-9]{1,64}$/

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const id = req.params.id
  if (typeof id !== "string" || !COUPON_ID_RE.test(id)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid coupon identifier")
  }
  const body = req.body
  if (!isPlainRecord(body) || Object.keys(body).length !== 1 || typeof body.is_active !== "boolean") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Coupon update accepts { is_active: boolean }")
  }
  const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
  const [existing] = await service.listCouponRules({ id }, { take: 1 })
  if (!existing) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Coupon not found")
  }
  const coupon = await service.updateCouponRules({
    id,
    is_active: (body as { is_active: boolean }).is_active,
  } as never)
  res.status(200).json({ coupon })
}
