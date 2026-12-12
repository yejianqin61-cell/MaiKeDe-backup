export const DEFAULT_UNPAID_TIMEOUT_MINUTES = 30
export const MIN_UNPAID_TIMEOUT_MINUTES = 5
export const MAX_UNPAID_TIMEOUT_MINUTES = 10_080

const EXPLICIT_UNPAID_STATUSES = new Set(["not_paid", "awaiting"])
const PAID_OR_AUTHORIZED_COLLECTION_STATUSES = new Set([
  "authorized",
  "partially_authorized",
  "completed",
  "captured",
  "partially_captured",
  "partially_refunded",
  "refunded",
])

export type OrderCandidateForTimeout = {
  id?: string
  status?: string | null
  canceled_at?: string | Date | null
  payment_status?: string | null
  created_at?: string | Date | null
  payment_collections?: ReadonlyArray<{
    id?: string
    status?: string | null
    payments?: ReadonlyArray<{
      id?: string
      captured_at?: string | Date | null
      canceled_at?: string | Date | null
      amount?: number | string | null
      authorized_amount?: number | string | null
      raw_authorized_amount?: { value?: string } | null
      captures?: ReadonlyArray<{ id?: string }> | null
    }> | null
  }> | null
  fulfillments?: ReadonlyArray<{
    id?: string
    canceled_at?: string | Date | null
  }> | null
}

export function parseUnpaidTimeoutMinutes(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") {
    return DEFAULT_UNPAID_TIMEOUT_MINUTES
  }
  if (typeof raw !== "string" && typeof raw !== "number") {
    return DEFAULT_UNPAID_TIMEOUT_MINUTES
  }
  const text = String(raw).trim()
  if (!/^[1-9]\d{0,4}$/.test(text)) {
    return DEFAULT_UNPAID_TIMEOUT_MINUTES
  }
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value < MIN_UNPAID_TIMEOUT_MINUTES || value > MAX_UNPAID_TIMEOUT_MINUTES) {
    return DEFAULT_UNPAID_TIMEOUT_MINUTES
  }
  return value
}

export function getUnpaidOrderCutoff(now: Date, timeoutMinutes: number): Date {
  const safeMinutes = parseUnpaidTimeoutMinutes(timeoutMinutes)
  return new Date(now.getTime() - safeMinutes * 60 * 1000)
}

function hasPositiveAmount(raw: unknown): boolean {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0
  if (typeof raw === "string") {
    const trimmed = raw.trim()
    if (!trimmed) return false
    const parsed = Number(trimmed)
    return !Number.isFinite(parsed) || parsed > 0
  }
  return false
}

function hasActivePaymentActivity(
  collections: OrderCandidateForTimeout["payment_collections"]
): boolean {
  if (!Array.isArray(collections)) {
    return true
  }
  for (const collection of collections) {
    if (!collection || typeof collection !== "object") return true
    const colStatus = typeof collection.status === "string" ? collection.status.toLowerCase() : ""
    if (PAID_OR_AUTHORIZED_COLLECTION_STATUSES.has(colStatus)) {
      return true
    }
    if (collection.payments !== undefined && collection.payments !== null) {
      if (!Array.isArray(collection.payments)) return true
      for (const payment of collection.payments) {
        if (!payment || typeof payment !== "object") return true
        if (payment.canceled_at) continue
        if (payment.captured_at) return true
        if (Array.isArray(payment.captures) && payment.captures.length > 0) return true
        if (hasPositiveAmount(payment.authorized_amount)) return true
        if (hasPositiveAmount(payment.raw_authorized_amount?.value)) return true
      }
    }
  }
  return false
}

function hasActiveFulfillment(
  fulfillments: OrderCandidateForTimeout["fulfillments"]
): boolean {
  if (fulfillments === undefined || fulfillments === null) return false
  if (!Array.isArray(fulfillments)) return true
  return fulfillments.some((item) => !item || !item.canceled_at)
}

export function shouldCancelUnpaidOrder(
  order: OrderCandidateForTimeout | null | undefined,
  cutoffDate: Date
): boolean {
  if (!order || typeof order.id !== "string" || !/^order_[A-Za-z0-9_-]{1,128}$/.test(order.id)) {
    return false
  }
  if (!(cutoffDate instanceof Date) || Number.isNaN(cutoffDate.getTime())) {
    return false
  }
  if (order.status !== "pending" || Boolean(order.canceled_at)) {
    return false
  }
  if (order.payment_status !== undefined && order.payment_status !== null) {
    if (typeof order.payment_status !== "string" || !EXPLICIT_UNPAID_STATUSES.has(order.payment_status)) {
      return false
    }
  }
  if (hasActivePaymentActivity(order.payment_collections)) {
    return false
  }
  if (hasActiveFulfillment(order.fulfillments)) {
    return false
  }
  if (!order.created_at) {
    return false
  }
  const createdAt = new Date(order.created_at)
  if (Number.isNaN(createdAt.getTime())) {
    return false
  }
  return createdAt.getTime() < cutoffDate.getTime()
}

const inFlightOrderCancellations = new Set<string>()

export async function runUnpaidOrderTimeoutSweep({
  now = new Date(),
  timeoutMinutes = parseUnpaidTimeoutMinutes(process.env.UNPAID_ORDER_TIMEOUT_MINUTES),
  listPendingOrders,
  refetchOrderById,
  cancelOrder,
  onCancelError,
}: {
  now?: Date
  timeoutMinutes?: number
  listPendingOrders: () => Promise<ReadonlyArray<OrderCandidateForTimeout>>
  refetchOrderById: (orderId: string) => Promise<OrderCandidateForTimeout | null | undefined>
  cancelOrder: (orderId: string) => Promise<void>
  onCancelError?: (orderId: string, error: unknown) => void
}): Promise<{
  evaluated: number
  canceledIds: string[]
  skippedPaidOrChangedIds: string[]
  failedIds: string[]
}> {
  const cutoff = getUnpaidOrderCutoff(now, timeoutMinutes)
  const candidates = await listPendingOrders()
  const canceledIds: string[] = []
  const skippedPaidOrChangedIds: string[] = []
  const failedIds: string[] = []

  for (const candidate of candidates) {
    if (!shouldCancelUnpaidOrder(candidate, cutoff) || !candidate.id) {
      continue
    }
    const orderId = candidate.id
    if (inFlightOrderCancellations.has(orderId)) {
      skippedPaidOrChangedIds.push(orderId)
      continue
    }
    inFlightOrderCancellations.add(orderId)
    try {
      const fresh = await refetchOrderById(orderId)
      if (!shouldCancelUnpaidOrder(fresh, cutoff)) {
        skippedPaidOrChangedIds.push(orderId)
        continue
      }
      await cancelOrder(orderId)
      canceledIds.push(orderId)
    } catch (error) {
      failedIds.push(orderId)
      onCancelError?.(orderId, error)
    } finally {
      inFlightOrderCancellations.delete(orderId)
    }
  }

  return {
    evaluated: candidates.length,
    canceledIds,
    skippedPaidOrChangedIds,
    failedIds,
  }
}
