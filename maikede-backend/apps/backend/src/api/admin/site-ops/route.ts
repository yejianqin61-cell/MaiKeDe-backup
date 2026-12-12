import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { parseAdminSiteOpsQuery, validateSiteOpCreate } from "../../../lib/site-ops-contract"
import { SITE_OPS_MODULE } from "../../../modules/site-ops"
import type SiteOpsModuleService from "../../../modules/site-ops/service"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const parsedQuery = parseAdminSiteOpsQuery(req.query)
  if ("error" in parsedQuery) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsedQuery.error)
  }
  const { limit, offset, type } = parsedQuery.value
  const service = req.scope.resolve<SiteOpsModuleService>(SITE_OPS_MODULE)
  const [items, count] = await service.listAndCountSiteOpItems(
    type ? { type } : {},
    {
      take: limit,
      skip: offset,
      order: { sort_order: "ASC", created_at: "DESC" },
    }
  )
  res.json({ site_ops: items, count, limit, offset })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const parsed = validateSiteOpCreate(req.body)
  if ("error" in parsed) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error)
  }
  const service = req.scope.resolve<SiteOpsModuleService>(SITE_OPS_MODULE)
  const item = await service.createSiteOpItems(parsed.value as never)
  res.status(201).json({ site_op: item })
}
