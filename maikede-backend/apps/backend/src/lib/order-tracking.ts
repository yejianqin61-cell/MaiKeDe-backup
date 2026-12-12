export type TrackingMilestoneKey = "placed" | "paid" | "shipped" | "delivered" | "completed"

export type PublicTrackingPackage = {
  fulfillment_id: string
  carrier: string | null
  tracking_number: string
  tracking_url: string | null
  shipped_at: string | null
  delivered_at: string | null
}

export type PublicOrderTracking = {
  order_id: string
  lifecycle_stage: "canceled" | TrackingMilestoneKey
  can_confirm_delivery: boolean
  customer_receipt_at: string | null
  packages: PublicTrackingPackage[]
  milestones: Array<{
    key: TrackingMilestoneKey
    reached: boolean
    at: string | null
  }>
}

function safeHttpsTrackingUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 1024 || /[\u0000-\u0020\u007f-\u009f\\]/.test(trimmed)) {
    return null
  }
  try {
    const parsed = new URL(trimmed)
    if (
      parsed.protocol === "https:" &&
      Boolean(parsed.hostname) &&
      !parsed.hostname.endsWith(".") &&
      !parsed.username &&
      !parsed.password
    ) {
      return trimmed
    }
  } catch {
    return null
  }
  return null
}

function validIsoOrNull(raw: unknown): string | null {
  if (!raw) return null
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.toISOString()
  if (typeof raw === "string") {
    const parsed = new Date(raw)
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
  }
  return null
}

function sanitizeTrackingNumber(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 80 || !/^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/.test(trimmed)) {
    return null
  }
  return trimmed
}

function sanitizeCarrier(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const collapsed = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()
  return collapsed ? collapsed.slice(0, 64) : null
}

export function buildOrderTrackingSummary(order: {
  id: string
  status?: string | null
  canceled_at?: string | Date | null
  created_at?: string | Date | null
  payment_status?: string | null
  metadata?: Record<string, unknown> | null
  payment_collections?: ReadonlyArray<{
    status?: string | null
    payments?: ReadonlyArray<{
      captured_at?: string | Date | null
      canceled_at?: string | Date | null
      captures?: ReadonlyArray<{ id?: string; created_at?: string | Date | null }> | null
    }> | null
  }> | null
  fulfillments?: ReadonlyArray<{
    id?: string
    shipped_at?: string | Date | null
    delivered_at?: string | Date | null
    canceled_at?: string | Date | null
    data?: Record<string, unknown> | null
    metadata?: Record<string, unknown> | null
    labels?: ReadonlyArray<{
      tracking_number?: string | null
      tracking_url?: string | null
    }> | null
  }> | null
}): PublicOrderTracking {
  const placedAt = validIsoOrNull(order.created_at)
  const isCanceled = order.status === "canceled" || Boolean(order.canceled_at)

  let paidAt: string | null = null
  let hasCaptureEvidence = false
  const capturedCollectionStatuses = new Set([
    "completed",
    "captured",
    "partially_captured",
    "partially_refunded",
    "refunded",
  ])
  for (const col of order.payment_collections ?? []) {
    if (!col) continue
    const colStatus = typeof col.status === "string" ? col.status.toLowerCase() : ""
    if (capturedCollectionStatuses.has(colStatus)) {
      hasCaptureEvidence = true
    }
    for (const pay of col.payments ?? []) {
      if (!pay || pay.canceled_at) continue
      const cap = validIsoOrNull(pay.captured_at)
      if (cap && (!paidAt || cap < paidAt)) paidAt = cap
      if (Array.isArray(pay.captures) && pay.captures.length > 0) {
        hasCaptureEvidence = true
        for (const c of pay.captures) {
          const cTime = validIsoOrNull(c?.created_at)
          if (cTime && (!paidAt || cTime < paidAt)) paidAt = cTime
        }
      }
    }
  }
  const isPaid =
    Boolean(paidAt) ||
    hasCaptureEvidence ||
    order.payment_status === "captured" ||
    order.payment_status === "partially_captured" ||
    order.payment_status === "partially_refunded" ||
    order.payment_status === "refunded"

  const activeFulfillments = (order.fulfillments ?? []).filter(
    (item) => item && !item.canceled_at
  )
  const packages: PublicTrackingPackage[] = []
  let earliestShippedAt: string | null = null
  let latestDeliveredAt: string | null = null

  for (const fulfillment of activeFulfillments) {
    const fId = typeof fulfillment.id === "string" ? fulfillment.id : "ful_unknown"
    const shippedAt = validIsoOrNull(fulfillment.shipped_at)
    const deliveredAt = validIsoOrNull(fulfillment.delivered_at)
    if (shippedAt && (!earliestShippedAt || shippedAt < earliestShippedAt)) {
      earliestShippedAt = shippedAt
    }
    if (deliveredAt && (!latestDeliveredAt || deliveredAt > latestDeliveredAt)) {
      latestDeliveredAt = deliveredAt
    }
    const carrier =
      sanitizeCarrier(fulfillment.metadata?.carrier) ??
      sanitizeCarrier(fulfillment.data?.carrier)
    const labels = Array.isArray(fulfillment.labels) ? fulfillment.labels : []
    for (const label of labels) {
      const trackingNumber = sanitizeTrackingNumber(label?.tracking_number)
      if (!trackingNumber) continue
      packages.push({
        fulfillment_id: fId,
        carrier,
        tracking_number: trackingNumber,
        tracking_url: safeHttpsTrackingUrl(label?.tracking_url),
        shipped_at: shippedAt,
        delivered_at: deliveredAt,
      })
    }
  }

  const customerReceiptAt = validIsoOrNull(order.metadata?.customer_receipt_at)
  const allFulfillmentsDelivered =
    activeFulfillments.length > 0 &&
    activeFulfillments.every((item) => Boolean(validIsoOrNull(item.delivered_at)))
  const isShipped =
    Boolean(earliestShippedAt) || packages.length > 0 || allFulfillmentsDelivered || Boolean(customerReceiptAt)
  const isDelivered = allFulfillmentsDelivered || Boolean(customerReceiptAt)
  const isCompleted = order.status === "completed" || Boolean(customerReceiptAt)

  let lifecycleStage: PublicOrderTracking["lifecycle_stage"] = "placed"
  if (isCanceled) lifecycleStage = "canceled"
  else if (isCompleted) lifecycleStage = "completed"
  else if (isDelivered) lifecycleStage = "delivered"
  else if (isShipped) lifecycleStage = "shipped"
  else if (isPaid) lifecycleStage = "paid"

  const isArchived = order.status === "archived"
  const canConfirmDelivery =
    !isCanceled && !isArchived && !isCompleted && !customerReceiptAt && isPaid && isShipped

  return {
    order_id: order.id,
    lifecycle_stage: lifecycleStage,
    can_confirm_delivery: canConfirmDelivery,
    customer_receipt_at: customerReceiptAt,
    packages,
    milestones: [
      { key: "placed", reached: true, at: placedAt },
      { key: "paid", reached: !isCanceled && isPaid, at: paidAt },
      { key: "shipped", reached: !isCanceled && isShipped, at: earliestShippedAt },
      {
        key: "delivered",
        reached: !isCanceled && isDelivered,
        at: customerReceiptAt ?? latestDeliveredAt,
      },
      {
        key: "completed",
        reached: !isCanceled && isCompleted,
        at: customerReceiptAt,
      },
    ],
  }
}
