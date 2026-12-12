import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SITE_OP_ID_PATTERN, validateSiteOpUpdate } from "../../../../lib/site-ops-contract"
import { SITE_OPS_MODULE } from "../../../../modules/site-ops"
import type SiteOpsModuleService from "../../../../modules/site-ops/service"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const id = req.params.id
  if (typeof id !== "string" || !SITE_OP_ID_PATTERN.test(id)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid site_op identifier")
  }
  const service = req.scope.resolve<SiteOpsModuleService>(SITE_OPS_MODULE)
  const [existing] = await service.listSiteOpItems({ id }, { take: 1 })
  if (!existing) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Site operation item not found")
  }
  const validated = validateSiteOpUpdate(existing, req.body)
  if ("error" in validated) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, validated.error)
  }
  const item = await service.updateSiteOpItems({ id, ...validated.value } as never)
  res.json({ site_op: item })
}

export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const id = req.params.id
  if (typeof id !== "string" || !SITE_OP_ID_PATTERN.test(id)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid site_op identifier")
  }
  const service = req.scope.resolve<SiteOpsModuleService>(SITE_OPS_MODULE)
  const [existing] = await service.listSiteOpItems({ id }, { take: 1 })
  if (!existing) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Site operation item not found")
  }
  await service.deleteSiteOpItems(id)
  res.status(200).json({ id, deleted: true })
}
