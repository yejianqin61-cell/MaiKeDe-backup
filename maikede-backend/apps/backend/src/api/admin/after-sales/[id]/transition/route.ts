import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  AFTER_SALES_ID_PATTERN,
  evaluateAfterSalesTransition,
  ExistingAfterSalesRecord,
  validateAfterSalesTransitionPayload,
} from "../../../../../lib/after-sales-contract"
import { AFTER_SALES_MODULE } from "../../../../../modules/after-sales"
import type AfterSalesModuleService from "../../../../../modules/after-sales/service"
import { REFUND_SAFETY_MODULE } from "../../../../../modules/refund-safety"
import type RefundSafetyModuleService from "../../../../../modules/refund-safety/service"

const activeCaseTransitions = new Set<string>()

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const id = req.params.id
  if (typeof id !== "string" || !AFTER_SALES_ID_PATTERN.test(id)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid after-sales case identifier")
  }
  const parsedBody = validateAfterSalesTransitionPayload(req.body)
  if ("error" in parsedBody) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsedBody.error)
  }

  if (activeCaseTransitions.has(id)) {
    throw new MedusaError(
      MedusaError.Types.CONFLICT,
      "Another transition is currently executing for this after-sales case"
    )
  }
  activeCaseTransitions.add(id)
  try {
    const service = req.scope.resolve<AfterSalesModuleService>(AFTER_SALES_MODULE)
    const [existingRaw] = await service.listAfterSalesRequests({ id }, { take: 1 })
    if (!existingRaw) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "After-sales case not found")
    }
    const existing = existingRaw as unknown as ExistingAfterSalesRecord

    let verifiedRefundIntent: {
      id: string
      status: string
      amount_minor: string
      currency_code: string
    } | null = null

    if (
      parsedBody.value.action === "complete" &&
      parsedBody.value.refund_intent_id
    ) {
      const refundService = req.scope.resolve<RefundSafetyModuleService>(REFUND_SAFETY_MODULE)
      const intent = await refundService.read(parsedBody.value.refund_intent_id)
      const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
      const { data: orders } = await query.graph({
        entity: "order",
        fields: ["id", "payment_collections.payments.id"],
        filters: { id: existing.order_id },
      })
      const order = Array.isArray(orders) ? orders[0] : undefined
      const orderPaymentIds = new Set<string>()
      for (const col of (order as any)?.payment_collections ?? []) {
        for (const pay of col?.payments ?? []) {
          if (typeof pay?.id === "string") orderPaymentIds.add(pay.id)
        }
      }
      if (!orderPaymentIds.has(intent.payment_id)) {
        throw new MedusaError(
          MedusaError.Types.CONFLICT,
          "refund_intent_id does not belong to a payment on this order"
        )
      }
      const siblingCases = (await service.listAfterSalesRequests(
        { refund_intent_id: intent.id },
        { take: 5 }
      )) as unknown as ExistingAfterSalesRecord[]
      if (siblingCases.some((c) => c.id !== existing.id)) {
        throw new MedusaError(
          MedusaError.Types.CONFLICT,
          "refund_intent_id is already linked to another after-sales case"
        )
      }
      verifiedRefundIntent = {
        id: intent.id,
        status: intent.status,
        amount_minor: intent.amount_minor,
        currency_code: intent.currency_code,
      }
    }

    if (
      parsedBody.value.action === "complete" &&
      parsedBody.value.replacement_order_id
    ) {
      const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
      const { data: replacementOrders } = await query.graph({
        entity: "order",
        fields: ["id", "customer_id", "status", "canceled_at"],
        filters: { id: parsedBody.value.replacement_order_id },
      })
      const replacement = Array.isArray(replacementOrders) ? replacementOrders[0] : undefined
      if (
        !replacement ||
        replacement.customer_id !== existing.customer_id ||
        replacement.status === "canceled" ||
        Boolean(replacement.canceled_at)
      ) {
        throw new MedusaError(
          MedusaError.Types.CONFLICT,
          "replacement_order_id must be an active order belonging to the same customer"
        )
      }
      const siblingExchanges = (await service.listAfterSalesRequests(
        { replacement_order_id: parsedBody.value.replacement_order_id },
        { take: 5 }
      )) as unknown as ExistingAfterSalesRecord[]
      if (siblingExchanges.some((c) => c.id !== existing.id && c.status !== "rejected")) {
        throw new MedusaError(
          MedusaError.Types.CONFLICT,
          "replacement_order_id is already linked to another after-sales case"
        )
      }
    }

    const evaluated = evaluateAfterSalesTransition({
      record: existing,
      transition: parsedBody.value,
      verifiedRefundIntent,
    })

    if (!evaluated.ok) {
      const errType =
        evaluated.status === 409
          ? MedusaError.Types.CONFLICT
          : MedusaError.Types.INVALID_DATA
      throw new MedusaError(errType, evaluated.message)
    }

    let restockedAt = existing.restocked_at
    if (evaluated.shouldRestockInventory) {
      const inventoryService = req.scope.resolve(Modules.INVENTORY) as {
        adjustInventory: (
          inventoryItemId: string,
          locationId: string,
          adjustment: number
        ) => Promise<unknown>
      }
      const restockedPairs: Array<{ invId: string; locId: string; qty: number }> = []
      try {
        for (const item of existing.items) {
          if (item.inventory_item_id && item.location_id && item.quantity > 0) {
            await inventoryService.adjustInventory(
              item.inventory_item_id,
              item.location_id,
              item.quantity
            )
            restockedPairs.push({
              invId: item.inventory_item_id,
              locId: item.location_id,
              qty: item.quantity,
            })
          }
        }
      } catch (err) {
        for (const done of restockedPairs) {
          await inventoryService
            .adjustInventory(done.invId, done.locId, -done.qty)
            .catch(() => undefined)
        }
        throw err
      }
      restockedAt = new Date()
    }

    const updated = await service.updateAfterSalesRequests({
      id: existing.id,
      status: evaluated.nextStatus,
      restocked_at: restockedAt,
      refund_intent_id: evaluated.refund_intent_id,
      replacement_order_id: evaluated.replacement_order_id,
      operator_note: evaluated.operator_note,
    } as never)

    res.status(200).json({ after_sales_request: updated })
  } finally {
    activeCaseTransitions.delete(id)
  }
}
