import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { requestCustomerId } from "../../../../auth/customer-author"
import {
  ExistingAfterSalesRecord,
  ORDER_ID_PATTERN,
  OrderSnapshotForAfterSales,
  validateAfterSalesCreateInput,
} from "../../../../../lib/after-sales-contract"
import { AFTER_SALES_MODULE } from "../../../../../modules/after-sales"
import type AfterSalesModuleService from "../../../../../modules/after-sales/service"

const orderSubmissionLocks = new Set<string>()

const ORDER_AFTER_SALES_FIELDS = [
  "id",
  "customer_id",
  "status",
  "canceled_at",
  "currency_code",
  "items.id",
  "items.quantity",
  "items.variant.inventory_items.inventory_item_id",
  "fulfillments.location_id",
  "payment_collections.payments.captures.raw_amount",
  "payment_collections.payments.captures.amount",
]

function parseMajorDecimalToMinor(raw: unknown): bigint {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return 0n
    return BigInt(Math.round(raw * 100))
  }
  if (typeof raw === "string") {
    const match = /^(0|[1-9][0-9]{0,13})(?:\.([0-9]{1,2})0*)?$/.exec(raw.trim())
    if (!match) return 0n
    return BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"))
  }
  return 0n
}

function buildOrderSnapshot(rawOrder: Record<string, any>): OrderSnapshotForAfterSales {
  let capturedMinor = 0n
  for (const col of rawOrder.payment_collections ?? []) {
    for (const payment of col?.payments ?? []) {
      for (const capture of payment?.captures ?? []) {
        const val = capture?.raw_amount?.value ?? capture?.amount
        capturedMinor += parseMajorDecimalToMinor(val)
      }
    }
  }
  const defaultLocationId =
    Array.isArray(rawOrder.fulfillments) && rawOrder.fulfillments[0]?.location_id
      ? String(rawOrder.fulfillments[0].location_id)
      : null

  const items = (Array.isArray(rawOrder.items) ? rawOrder.items : []).map((item: any) => {
    const invLink = item?.variant?.inventory_items?.[0]
    return {
      id: String(item.id),
      quantity: typeof item.quantity === "number" ? item.quantity : 0,
      inventory_item_id:
        typeof invLink?.inventory_item_id === "string" ? invLink.inventory_item_id : null,
      location_id: defaultLocationId,
    }
  })

  const rawCurrency = String(rawOrder.currency_code || "usd").toLowerCase()
  return {
    id: String(rawOrder.id),
    customer_id: typeof rawOrder.customer_id === "string" ? rawOrder.customer_id : null,
    status: typeof rawOrder.status === "string" ? rawOrder.status : null,
    canceled_at: rawOrder.canceled_at ?? null,
    currency_code: rawCurrency === "eur" ? "eur" : "usd",
    captured_minor: capturedMinor.toString(),
    items,
  }
}

function toPublicAfterSales(record: Record<string, any>) {
  return {
    id: record.id,
    order_id: record.order_id,
    kind: record.kind,
    reason_code: record.reason_code,
    reason_note: record.reason_note ?? null,
    items: Array.isArray(record.items)
      ? record.items.map((it: any) => ({
          line_item_id: it.line_item_id,
          quantity: it.quantity,
        }))
      : [],
    requested_amount_minor: record.requested_amount_minor,
    currency_code: record.currency_code,
    status: record.status,
    restocked_at: record.restocked_at ?? null,
    replacement_order_id: record.replacement_order_id ?? null,
    operator_note: record.operator_note ?? null,
    created_at: record.created_at ?? null,
  }
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const orderId = req.params.id
  if (typeof orderId !== "string" || !ORDER_ID_PATTERN.test(orderId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid order identifier")
  }
  const customerId = requestCustomerId(req)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "customer_id"],
    filters: { id: orderId },
  })
  const order = Array.isArray(data) ? data[0] : undefined
  if (!order || order.customer_id !== customerId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")
  }
  const service = req.scope.resolve<AfterSalesModuleService>(AFTER_SALES_MODULE)
  const records = await service.listAfterSalesRequests(
    { order_id: orderId, customer_id: customerId },
    { take: 50, order: { created_at: "DESC" } }
  )
  res.json({
    after_sales: records.map((row) => toPublicAfterSales(row as Record<string, any>)),
    count: records.length,
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const orderId = req.params.id
  if (typeof orderId !== "string" || !ORDER_ID_PATTERN.test(orderId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid order identifier")
  }
  const customerId = requestCustomerId(req)

  if (orderSubmissionLocks.has(orderId)) {
    throw new MedusaError(
      MedusaError.Types.CONFLICT,
      "Another after-sales submission is currently in progress for this order"
    )
  }
  orderSubmissionLocks.add(orderId)
  try {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "order",
      fields: ORDER_AFTER_SALES_FIELDS,
      filters: { id: orderId },
    })
    const rawOrder = Array.isArray(data) ? data[0] : undefined
    if (!rawOrder || rawOrder.customer_id !== customerId) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")
    }

    const service = req.scope.resolve<AfterSalesModuleService>(AFTER_SALES_MODULE)
    const existing = (await service.listAfterSalesRequests(
      { order_id: orderId },
      { take: 100 }
    )) as unknown as ExistingAfterSalesRecord[]

    const snapshot = buildOrderSnapshot(rawOrder as Record<string, any>)
    const decision = validateAfterSalesCreateInput({
      body: req.body,
      order: snapshot,
      authenticatedCustomerId: customerId,
      existingRequests: existing,
    })

    if (decision.kind === "error") {
      const errType =
        decision.status === 403
          ? MedusaError.Types.FORBIDDEN
          : decision.status === 409
            ? MedusaError.Types.CONFLICT
            : MedusaError.Types.INVALID_DATA
      throw new MedusaError(errType, decision.message)
    }

    if (decision.kind === "idempotent") {
      res.status(200).json({
        after_sales_request: toPublicAfterSales(decision.record as Record<string, any>),
      })
      return
    }

    const created = await service.createAfterSalesRequests(decision.value as never)
    res.status(201).json({
      after_sales_request: toPublicAfterSales(created as unknown as Record<string, any>),
    })
  } finally {
    orderSubmissionLocks.delete(orderId)
  }
}
