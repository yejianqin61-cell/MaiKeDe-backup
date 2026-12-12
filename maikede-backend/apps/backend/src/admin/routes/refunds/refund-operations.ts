export type RefundStatus = "prepared" | "dispatching" | "unknown" | "succeeded" | "cancelled"
export type RefundAction = "execute" | "cancel" | "reconcile"
export type RefundDraft = { payment_id: string; amount: string; note?: string }
export type RefundPrepareRequest = RefundDraft & { business_key: string }

type DraftIdentity = Pick<RefundPrepareRequest, "payment_id" | "amount" | "business_key">
type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">
const storageKey = "maikede.admin.refunds.prepare.v1"

export function refundRequestStatus(error: unknown): number | undefined {
  const status = error && typeof error === "object" && "status" in error ? error.status : undefined
  return typeof status === "number" ? status : undefined
}

export function isRefundAccessDenied(error: unknown): boolean {
  const status = refundRequestStatus(error)
  return status === 401 || status === 403
}

export function refundActions(status: RefundStatus, expiresAt: string | null, now = Date.now()): RefundAction[] {
  if (status === "prepared") return ["execute", "cancel"]
  if (status === "unknown") return ["reconcile"]
  if (status === "dispatching" && expiresAt && Date.parse(expiresAt) <= now) return ["reconcile"]
  return []
}

export function readRefundDraft(storage?: DraftStorage): DraftIdentity | undefined {
  try {
    const encoded = storage?.getItem(storageKey)
    if (!encoded) return undefined
    const saved = JSON.parse(encoded)
    if (typeof saved?.payment_id === "string" && /^pay_[A-Za-z0-9_-]{1,128}$/.test(saved.payment_id) &&
      typeof saved.amount === "string" && /^(?:0|[1-9][0-9]{0,15})\.[0-9]{2}$/.test(saved.amount) &&
      typeof saved.business_key === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved.business_key)) {
      return { payment_id: saved.payment_id, amount: saved.amount, business_key: saved.business_key }
    }
  } catch {
    return undefined
  }
  return undefined
}

export function createRefundSubmission<T>(
  send: (input: RefundPrepareRequest) => Promise<T>,
  { storage, uuid = () => globalThis.crypto.randomUUID() }: { storage?: DraftStorage; uuid?: () => string } = {},
) {
  let draftIdentity = readRefundDraft(storage)
  let earlierOutcomeUnknown = !!draftIdentity
  let inFlight: Promise<T> | undefined
  function clearDraft() {
    draftIdentity = undefined
    earlierOutcomeUnknown = false
    try {
      storage?.removeItem(storageKey)
    } catch {
      storage = undefined
    }
  }
  return (draft: RefundDraft): Promise<T> => {
    const { payment_id, amount } = draft
    if (draftIdentity && (draftIdentity.payment_id !== payment_id || draftIdentity.amount !== amount)) {
      return Promise.reject(new Error("Retry the previous payment and amount before starting a different refund."))
    }
    if (inFlight) return inFlight
    draftIdentity ??= { payment_id, amount, business_key: uuid() }
    const business_key = draftIdentity.business_key
    try {
      storage?.setItem(storageKey, JSON.stringify(draftIdentity))
    } catch {
      storage = undefined
    }
    inFlight = Promise.resolve().then(() => send({ ...draft, business_key })).then((response) => {
      clearDraft()
      return response
    }, (error: unknown) => {
      const status = refundRequestStatus(error)
      if (!earlierOutcomeUnknown && (isRefundAccessDenied(error) || status === 400 || status === 404 || status === 409)) clearDraft()
      else earlierOutcomeUnknown = true
      throw error
    }).finally(() => {
      inFlight = undefined
    })
    return inFlight
  }
}

export function formatRefundAmount(amountMinor: string, currency: string): string {
  if (!/^[1-9][0-9]{0,17}$/.test(amountMinor)) return "Unavailable"
  const digits = amountMinor.padStart(3, "0")
  return `${currency.toUpperCase()} ${digits.slice(0, -2)}.${digits.slice(-2)}`
}
