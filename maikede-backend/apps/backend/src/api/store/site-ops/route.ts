import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { filterActiveSiteOps, SITE_OP_TYPES, type SiteOpType } from "../../../lib/site-ops-contract"
import { SITE_OPS_MODULE } from "../../../modules/site-ops"
import type SiteOpsModuleService from "../../../modules/site-ops/service"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const rawType = req.query?.type
  const rawCategory = req.query?.category_handle
  let type: SiteOpType | undefined
  if (rawType !== undefined && rawType !== "") {
    if (typeof rawType !== "string" || !(SITE_OP_TYPES as readonly string[]).includes(rawType)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid site_op type filter")
    }
    type = rawType as SiteOpType
  }
  let category_handle: string | undefined
  if (rawCategory !== undefined && rawCategory !== "") {
    if (typeof rawCategory !== "string" || !/^[a-z0-9][a-z0-9-_]{0,127}$/i.test(rawCategory)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid category_handle filter")
    }
    category_handle = rawCategory
  }
  const service = req.scope.resolve<SiteOpsModuleService>(SITE_OPS_MODULE)
  const candidates = await service.listSiteOpItems(
    { is_active: true, ...(type ? { type } : {}) },
    { take: 200, order: { sort_order: "ASC", created_at: "DESC" } }
  )
  const active = filterActiveSiteOps(candidates, Date.now(), { type, category_handle })
  res.json({ site_ops: active, count: active.length })
}
