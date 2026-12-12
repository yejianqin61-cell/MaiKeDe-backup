export const AFTER_SALES_KINDS = ["refund_only", "return_refund", "exchange_rebook"] as const
export type AfterSalesKind = (typeof AFTER_SALES_KINDS)[number]

export const AFTER_SALES_REASONS = [
  "damaged",
  "wrong_item",
  "quality_issue",
  "size_mismatch",
  "other",
] as const
export type AfterSalesReason = (typeof AFTER_SALES_REASONS)[number]

export const AFTER_SALES_STATUSES = [
  "requested",
  "approved",
  "received_restocked",
  "completed",
  "rejected",
] as const
export type AfterSalesStatus = (typeof AFTER_SALES_STATUSES)[number]

export const AFTER_SALES_ID_PATTERN = /^asr_[A-Za-z0-9]{1,64}$/
export const ORDER_ID_PATTERN = /^order_[A-Za-z0-9_-]{1,128}$/
export const CUSTOMER_ID_PATTERN = /^cus_[A-Za-z0-9_-]{1,128}$/
export const UUID_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const REFUND_INTENT_ID_PATTERN = /^rfi_[a-f0-9]{40}$/
const POSITIVE_MINOR_PATTERN = /^[1-9][0-9]{0,15}$/
const NON_NEGATIVE_MINOR_PATTERN = /^(?:0|[1-9][0-9]{0,15})$/
const LINE_ITEM_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

export type AfterSalesLineItem = {
  line_item_id: string
  quantity: number
  inventory_item_id?: string | null
  location_id?: string | null
}

export type OrderSnapshotForAfterSales = {
  id: string
  customer_id: string | null
  status?: string | null
  canceled_at?: string | Date | null
  currency_code: "usd" | "eur"
  captured_minor: string
  items: ReadonlyArray<{
    id: string
    quantity: number
    inventory_item_id?: string | null
    location_id?: string | null
  }>
}

export type ExistingAfterSalesRecord = {
  id: string
  order_id: string
  customer_id: string
  business_key: string
  kind: AfterSalesKind
  reason_code: AfterSalesReason
  reason_note: string | null
  items: AfterSalesLineItem[]
  requested_amount_minor: string
  currency_code: "usd" | "eur"
  status: AfterSalesStatus
  restocked_at: Date | string | null
  refund_intent_id: string | null
  replacement_order_id: string | null
  operator_note: string | null
}

export type ValidatedAfterSalesCreate = {
  order_id: string
  customer_id: string
  business_key: string
  kind: AfterSalesKind
  reason_code: AfterSalesReason
  reason_note: string | null
  items: AfterSalesLineItem[]
  requested_amount_minor: string
  currency_code: "usd" | "eur"
}

export type AfterSalesTransitionAction =
  | { action: "approve"; operator_note?: string | null }
  | { action: "reject"; operator_note: string }
  | { action: "receive_and_restock"; operator_note?: string | null }
  | {
      action: "complete"
      refund_intent_id?: string | null
      replacement_order_id?: string | null
      operator_note?: string | null
    }

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function cleanOptionalNote(raw: unknown, maxLen = 500): string | null | "invalid" {
  if (raw === undefined || raw === null || raw === "") return null
  if (typeof raw !== "string") return "invalid"
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw)) return "invalid"
  const collapsed = raw.replace(/\s+/g, " ").trim()
  if (!collapsed) return null
  return collapsed.length <= maxLen ? collapsed : "invalid"
}

export function validateAfterSalesCreateInput({
  body,
  order,
  authenticatedCustomerId,
  existingRequests,
}: {
  body: unknown
  order: OrderSnapshotForAfterSales
  authenticatedCustomerId: string
  existingRequests: ReadonlyArray<ExistingAfterSalesRecord>
}):
  | { kind: "idempotent"; record: ExistingAfterSalesRecord }
  | { kind: "create"; value: ValidatedAfterSalesCreate }
  | { kind: "error"; status: 400 | 403 | 409; message: string } {
  if (!CUSTOMER_ID_PATTERN.test(authenticatedCustomerId) || order.customer_id !== authenticatedCustomerId) {
    return { kind: "error", status: 403, message: "Order does not belong to the signed-in customer" }
  }
  if (!ORDER_ID_PATTERN.test(order.id)) {
    return { kind: "error", status: 400, message: "Invalid order identifier" }
  }
  if (order.status === "canceled" || Boolean(order.canceled_at)) {
    return { kind: "error", status: 409, message: "Canceled orders are not eligible for after-sales requests" }
  }
  if (!NON_NEGATIVE_MINOR_PATTERN.test(order.captured_minor)) {
    return { kind: "error", status: 409, message: "Order captured total is unavailable" }
  }
  if (!isPlainRecord(body)) {
    return { kind: "error", status: 400, message: "After-sales payload must be an object" }
  }
  const allowed = new Set([
    "business_key",
    "kind",
    "reason_code",
    "reason_note",
    "items",
    "requested_amount_minor",
  ])
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) {
      return { kind: "error", status: 400, message: `Unexpected field: ${key}` }
    }
  }

  const rawKey = typeof body.business_key === "string" ? body.business_key.trim().toLowerCase() : ""
  if (!UUID_KEY_PATTERN.test(rawKey)) {
    return { kind: "error", status: 400, message: "business_key must be a valid UUID" }
  }

  const reqKind = body.kind
  if (typeof reqKind !== "string" || !(AFTER_SALES_KINDS as readonly string[]).includes(reqKind)) {
    return { kind: "error", status: 400, message: "Invalid after-sales kind" }
  }

  const reason = body.reason_code
  if (typeof reason !== "string" || !(AFTER_SALES_REASONS as readonly string[]).includes(reason)) {
    return { kind: "error", status: 400, message: "Invalid reason_code" }
  }

  const reasonNote = cleanOptionalNote(body.reason_note, 500)
  if (reasonNote === "invalid") {
    return { kind: "error", status: 400, message: "Invalid reason_note" }
  }

  const rawAmount =
    body.requested_amount_minor === undefined && reqKind === "exchange_rebook"
      ? "0"
      : body.requested_amount_minor
  if (typeof rawAmount !== "string") {
    return { kind: "error", status: 400, message: "requested_amount_minor must be a minor-unit string" }
  }
  if (reqKind === "exchange_rebook") {
    if (rawAmount !== "0") {
      return { kind: "error", status: 400, message: "exchange_rebook must request 0 minor refund amount" }
    }
  } else if (!POSITIVE_MINOR_PATTERN.test(rawAmount)) {
    return { kind: "error", status: 400, message: "Refund request amount must be a positive minor-unit integer" }
  }

  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 50) {
    return { kind: "error", status: 400, message: "items must contain 1 to 50 order lines" }
  }

  const orderItemsById = new Map(order.items.map((item) => [item.id, item]))
  const seenLines = new Set<string>()
  const normalizedItems: AfterSalesLineItem[] = []

  for (let i = 0; i < body.items.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(body.items, i)) {
      return { kind: "error", status: 400, message: "Sparse items array is invalid" }
    }
    const entry = body.items[i]
    if (!isPlainRecord(entry)) {
      return { kind: "error", status: 400, message: "Invalid after-sales item object" }
    }
    for (const k of Object.keys(entry)) {
      if (k !== "line_item_id" && k !== "quantity") {
        return { kind: "error", status: 400, message: `Unexpected item field: ${k}` }
      }
    }
    const lineId = typeof entry.line_item_id === "string" ? entry.line_item_id.trim() : ""
    const qty = entry.quantity
    if (
      !LINE_ITEM_ID_PATTERN.test(lineId) ||
      seenLines.has(lineId) ||
      typeof qty !== "number" ||
      !Number.isSafeInteger(qty) ||
      qty < 1 ||
      qty > 10_000
    ) {
      return { kind: "error", status: 400, message: "Invalid or duplicate line_item_id / quantity" }
    }
    const orderedLine = orderItemsById.get(lineId)
    if (!orderedLine) {
      return { kind: "error", status: 400, message: `Line item ${lineId} does not belong to order` }
    }
    seenLines.add(lineId)
    normalizedItems.push({
      line_item_id: lineId,
      quantity: qty,
      inventory_item_id: orderedLine.inventory_item_id ?? null,
      location_id: orderedLine.location_id ?? null,
    })
  }

  normalizedItems.sort((a, b) => a.line_item_id.localeCompare(b.line_item_id))

  const duplicateByKey = existingRequests.find(
    (req) => req.order_id === order.id && req.business_key.toLowerCase() === rawKey
  )
  if (duplicateByKey) {
    const existingItemsSorted = [...duplicateByKey.items]
      .map((it) => ({ line_item_id: it.line_item_id, quantity: it.quantity }))
      .sort((a, b) => a.line_item_id.localeCompare(b.line_item_id))
    const candidateItemsComparable = normalizedItems.map((it) => ({
      line_item_id: it.line_item_id,
      quantity: it.quantity,
    }))
    if (
      duplicateByKey.kind === reqKind &&
      duplicateByKey.requested_amount_minor === rawAmount &&
      JSON.stringify(existingItemsSorted) === JSON.stringify(candidateItemsComparable)
    ) {
      return { kind: "idempotent", record: duplicateByKey }
    }
    return {
      kind: "error",
      status: 409,
      message: "business_key already belongs to a different after-sales payload",
    }
  }

  const activeRequests = existingRequests.filter((req) => req.status !== "rejected")
  const claimedQuantities = new Map<string, number>()
  let claimedMinor = 0n
  let hasActiveExchange = false

  for (const active of activeRequests) {
    if (active.kind === "exchange_rebook") {
      hasActiveExchange = true
    }
    if (NON_NEGATIVE_MINOR_PATTERN.test(active.requested_amount_minor)) {
      claimedMinor += BigInt(active.requested_amount_minor)
    }
    for (const line of active.items) {
      claimedQuantities.set(
        line.line_item_id,
        (claimedQuantities.get(line.line_item_id) ?? 0) + line.quantity
      )
    }
  }

  for (const requestedLine of normalizedItems) {
    const orderedLine = orderItemsById.get(requestedLine.line_item_id)!
    const totalClaimed =
      (claimedQuantities.get(requestedLine.line_item_id) ?? 0) + requestedLine.quantity
    if (totalClaimed > orderedLine.quantity) {
      return {
        kind: "error",
        status: 409,
        message: `Requested quantity for ${requestedLine.line_item_id} exceeds purchased quantity`,
      }
    }
  }

  const capturedBig = BigInt(order.captured_minor)
  if (capturedBig <= 0n) {
    return {
      kind: "error",
      status: 409,
      message: "Unpaid orders without captured funds are not eligible for after-sales requests",
    }
  }
  const nextClaimedMinor = claimedMinor + BigInt(rawAmount)
  if (reqKind === "exchange_rebook") {
    if (claimedMinor >= capturedBig) {
      return {
        kind: "error",
        status: 409,
        message: "Cumulative refund and exchange requests exceed the captured order total",
      }
    }
  } else if (
    nextClaimedMinor > capturedBig ||
    (hasActiveExchange && nextClaimedMinor >= capturedBig)
  ) {
    return {
      kind: "error",
      status: 409,
      message: "Cumulative refund requests exceed the captured order total",
    }
  }

  return {
    kind: "create",
    value: {
      order_id: order.id,
      customer_id: authenticatedCustomerId,
      business_key: rawKey,
      kind: reqKind as AfterSalesKind,
      reason_code: reason as AfterSalesReason,
      reason_note: reasonNote,
      items: normalizedItems,
      requested_amount_minor: rawAmount,
      currency_code: order.currency_code,
    },
  }
}

export function validateAfterSalesTransitionPayload(
  body: unknown
): { value: AfterSalesTransitionAction } | { error: string } {
  if (!isPlainRecord(body)) return { error: "Transition payload must be an object" }
  const action = body.action
  const note = cleanOptionalNote(body.operator_note, 500)
  if (note === "invalid") return { error: "Invalid operator_note" }

  if (action === "approve" || action === "receive_and_restock") {
    for (const k of Object.keys(body)) {
      if (k !== "action" && k !== "operator_note") return { error: `Unexpected field: ${k}` }
    }
    return { value: { action, operator_note: note } }
  }

  if (action === "reject") {
    for (const k of Object.keys(body)) {
      if (k !== "action" && k !== "operator_note") return { error: `Unexpected field: ${k}` }
    }
    if (!note || note.length < 3) {
      return { error: "Rejection requires an operator_note of at least 3 characters" }
    }
    return { value: { action: "reject", operator_note: note } }
  }

  if (action === "complete") {
    for (const k of Object.keys(body)) {
      if (
        k !== "action" &&
        k !== "operator_note" &&
        k !== "refund_intent_id" &&
        k !== "replacement_order_id"
      ) {
        return { error: `Unexpected field: ${k}` }
      }
    }
    const refundIntentId =
      body.refund_intent_id === undefined || body.refund_intent_id === null || body.refund_intent_id === ""
        ? null
        : typeof body.refund_intent_id === "string"
          ? body.refund_intent_id.trim()
          : "invalid"
    if (refundIntentId !== null && !REFUND_INTENT_ID_PATTERN.test(refundIntentId)) {
      return { error: "Invalid refund_intent_id format" }
    }
    const replacementOrderId =
      body.replacement_order_id === undefined ||
      body.replacement_order_id === null ||
      body.replacement_order_id === ""
        ? null
        : typeof body.replacement_order_id === "string"
          ? body.replacement_order_id.trim()
          : "invalid"
    if (replacementOrderId !== null && !ORDER_ID_PATTERN.test(replacementOrderId)) {
      return { error: "Invalid replacement_order_id format" }
    }
    return {
      value: {
        action: "complete",
        refund_intent_id: refundIntentId,
        replacement_order_id: replacementOrderId,
        operator_note: note,
      },
    }
  }

  return { error: "Unsupported transition action" }
}

export function evaluateAfterSalesTransition({
  record,
  transition,
  verifiedRefundIntent,
}: {
  record: ExistingAfterSalesRecord
  transition: AfterSalesTransitionAction
  verifiedRefundIntent?: {
    id: string
    status: string
    amount_minor: string
    currency_code: string
  } | null
}):
  | {
      ok: true
      nextStatus: AfterSalesStatus
      shouldRestockInventory: boolean
      refund_intent_id: string | null
      replacement_order_id: string | null
      operator_note: string | null
    }
  | { ok: false; status: 400 | 409; message: string } {
  if (transition.action === "approve") {
    if (record.status !== "requested") {
      return { ok: false, status: 409, message: "Only requested cases can be approved" }
    }
    return {
      ok: true,
      nextStatus: "approved",
      shouldRestockInventory: false,
      refund_intent_id: record.refund_intent_id,
      replacement_order_id: record.replacement_order_id,
      operator_note: transition.operator_note ?? record.operator_note,
    }
  }

  if (transition.action === "reject") {
    if (record.status !== "requested" && record.status !== "approved") {
      return { ok: false, status: 409, message: "Cannot reject after goods receipt or completion" }
    }
    if (record.restocked_at !== null) {
      return { ok: false, status: 409, message: "Restocked returns cannot be rejected" }
    }
    return {
      ok: true,
      nextStatus: "rejected",
      shouldRestockInventory: false,
      refund_intent_id: null,
      replacement_order_id: null,
      operator_note: transition.operator_note,
    }
  }

  if (transition.action === "receive_and_restock") {
    if (record.kind === "refund_only") {
      return { ok: false, status: 409, message: "refund_only cases do not restock physical inventory" }
    }
    if (record.status !== "approved" || record.restocked_at !== null) {
      return {
        ok: false,
        status: 409,
        message: "Only approved physical returns without prior restock can be received",
      }
    }
    const allItemsRestockable =
      Array.isArray(record.items) &&
      record.items.length > 0 &&
      record.items.every(
        (item) =>
          Boolean(item) &&
          typeof item.inventory_item_id === "string" &&
          item.inventory_item_id.trim().length > 0 &&
          typeof item.location_id === "string" &&
          item.location_id.trim().length > 0 &&
          typeof item.quantity === "number" &&
          Number.isSafeInteger(item.quantity) &&
          item.quantity > 0
      )
    if (!allItemsRestockable) {
      return {
        ok: false,
        status: 409,
        message: "Physical return items are missing warehouse location or inventory mapping",
      }
    }
    return {
      ok: true,
      nextStatus: "received_restocked",
      shouldRestockInventory: true,
      refund_intent_id: record.refund_intent_id,
      replacement_order_id: record.replacement_order_id,
      operator_note: transition.operator_note ?? record.operator_note,
    }
  }

  if (record.kind === "refund_only") {
    if (record.status !== "approved") {
      return { ok: false, status: 409, message: "refund_only requires approval before completion" }
    }
  } else if (record.status !== "received_restocked" || record.restocked_at === null) {
    return {
      ok: false,
      status: 409,
      message: "Physical returns and exchanges require warehouse receipt & restock before completion",
    }
  }

  if (record.kind === "exchange_rebook") {
    if (transition.refund_intent_id) {
      return { ok: false, status: 400, message: "exchange_rebook must link a replacement_order_id, not a refund_intent_id" }
    }
    if (!transition.replacement_order_id || transition.replacement_order_id === record.order_id) {
      return {
        ok: false,
        status: 400,
        message: "exchange_rebook completion requires a distinct replacement_order_id",
      }
    }
    return {
      ok: true,
      nextStatus: "completed",
      shouldRestockInventory: false,
      refund_intent_id: null,
      replacement_order_id: transition.replacement_order_id,
      operator_note: transition.operator_note ?? record.operator_note,
    }
  }

  if (!transition.refund_intent_id) {
    return { ok: false, status: 400, message: "Refund completion requires a settled refund_intent_id" }
  }
  if (
    !verifiedRefundIntent ||
    verifiedRefundIntent.id !== transition.refund_intent_id ||
    verifiedRefundIntent.status !== "succeeded" ||
    verifiedRefundIntent.amount_minor !== record.requested_amount_minor ||
    verifiedRefundIntent.currency_code !== record.currency_code
  ) {
    return {
      ok: false,
      status: 409,
      message: "refund_intent_id is not settled or does not match the after-sales amount and currency",
    }
  }

  return {
    ok: true,
    nextStatus: "completed",
    shouldRestockInventory: false,
    refund_intent_id: transition.refund_intent_id,
    replacement_order_id: null,
    operator_note: transition.operator_note ?? record.operator_note,
  }
}
