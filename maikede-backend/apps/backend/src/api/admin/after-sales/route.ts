import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  AFTER_SALES_STATUSES,
  AfterSalesStatus,
  ORDER_ID_PATTERN,
} from "../../../lib/after-sales-contract"
import { AFTER_SALES_MODULE } from "../../../modules/after-sales"
import type AfterSalesModuleService from "../../../modules/after-sales/service"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const rawQuery = req.query
  if (rawQuery !== undefined && rawQuery !== null && (typeof rawQuery !== "object" || Array.isArray(rawQuery))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid query parameters")
  }
  const q = (rawQuery ?? {}) as Record<string, unknown>
  let limit = 25
  let offset = 0
  if (q.limit !== undefined) {
    if (typeof q.limit !== "string" || !/^(?:[1-9]\d?)$/.test(q.limit)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid limit")
    }
    limit = Number(q.limit)
    if (limit > 50) throw new MedusaError(MedusaError.Types.INVALID_DATA, "limit max is 50")
  }
  if (q.offset !== undefined) {
    if (typeof q.offset !== "string" || !/^(?:0|[1-9]\d{0,5})$/.test(q.offset)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid offset")
    }
    offset = Number(q.offset)
  }
  const filter: Record<string, unknown> = {}
  if (q.status !== undefined && q.status !== "") {
    if (
      typeof q.status !== "string" ||
      !(AFTER_SALES_STATUSES as readonly string[]).includes(q.status)
    ) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid status filter")
    }
    filter.status = q.status as AfterSalesStatus
  }
  if (q.order_id !== undefined && q.order_id !== "") {
    if (typeof q.order_id !== "string" || !ORDER_ID_PATTERN.test(q.order_id)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid order_id filter")
    }
    filter.order_id = q.order_id
  }

  const service = req.scope.resolve<AfterSalesModuleService>(AFTER_SALES_MODULE)
  const [rows, count] = await service.listAndCountAfterSalesRequests(filter, {
    take: limit,
    skip: offset,
    order: { created_at: "DESC" },
  })
  res.json({ after_sales: rows, count, limit, offset })
}
