"use client"

import { Button, Heading, Input, Label, Text, Textarea } from "@medusajs/ui"
import { FormEvent, useCallback, useEffect, useRef, useState } from "react"
import { safeStorefrontHref, StoreLocale } from "../../../../lib/util/bilingual"

type TrackingPackage = {
  fulfillment_id: string
  carrier: string | null
  tracking_number: string
  tracking_url: string | null
  shipped_at: string | null
  delivered_at: string | null
}

type TrackingSummary = {
  order_id: string
  lifecycle_stage: "canceled" | "placed" | "paid" | "shipped" | "delivered" | "completed"
  can_confirm_delivery: boolean
  customer_receipt_at: string | null
  packages: TrackingPackage[]
  milestones: Array<{
    key: "placed" | "paid" | "shipped" | "delivered" | "completed"
    reached: boolean
    at: string | null
  }>
}

type AfterSalesCase = {
  id: string
  order_id: string
  kind: "refund_only" | "return_refund" | "exchange_rebook"
  reason_code: string
  reason_note: string | null
  requested_amount_minor: string
  currency_code: string
  status: "requested" | "approved" | "received_restocked" | "completed" | "rejected"
  restocked_at: string | null
  replacement_order_id: string | null
}

type OrderItemLite = {
  id: string
  title?: string | null
  quantity: number
}

const MAJOR_AMOUNT_RE = /^(0|[1-9]\d{0,9})\.(\d{2})$/

const HUNDRED = BigInt(100)
const ZERO = BigInt(0)

function parseMajorToMinorString(raw: string): string | null {
  const match = MAJOR_AMOUNT_RE.exec(raw.trim())
  if (!match) return null
  const minor = BigInt(match[1]) * HUNDRED + BigInt(match[2])
  return minor > ZERO ? minor.toString() : null
}

function formatMinorDisplay(minor: string, currency: string): string {
  if (!/^\d+$/.test(minor)) return `${currency.toUpperCase()} 0.00`
  const val = BigInt(minor)
  return `${currency.toUpperCase()} ${(val / HUNDRED).toString()}.${(val % HUNDRED).toString().padStart(2, "0")}`
}

function makeUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID()
  }
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (ch) => {
    const num = Number(ch)
    return (num ^ (Math.floor(Math.random() * 16) >> (num / 4))).toString(16)
  })
}

const copy = {
  en: {
    trackingHeading: "Shipment tracking & delivery receipt",
    stageLabel: "Current stage",
    noPackages: "Tracking numbers will appear once the warehouse dispatches your parcel.",
    trackLink: "Track parcel →",
    confirmDelivery: "Confirm delivery received",
    deliveryConfirmed: "Delivery confirmed. Order completed.",
    afterSalesHeading: "After-sales service (Refund / Return / Exchange)",
    noCases: "No after-sales requests for this order.",
    kindLabel: "Service type",
    kindReturnRefund: "Return & refund",
    kindRefundOnly: "Refund without return",
    kindExchange: "Exchange (return & replacement order)",
    reasonLabel: "Reason",
    lineLabel: "Order item",
    qtyLabel: "Quantity",
    amountLabel: "Refund amount (e.g. 15.00)",
    noteLabel: "Additional details",
    submitRequest: "Submit after-sales request",
    submittedMsg: "After-sales request recorded.",
    errAmount: "Enter a positive refund amount with two decimals (e.g. 15.00).",
    errQty: "Enter a valid positive integer quantity within the ordered line limit.",
    errSubmit: "Could not submit request. Check item limits or sign-in status.",
    errDelivery: "Could not confirm delivery right now.",
    replacementPrefix: "Replacement order:",
  },
  zh: {
    trackingHeading: "物流轨迹与签收确认",
    stageLabel: "当前节点",
    noPackages: "仓库发货后将在此展示承运商与运单号。",
    trackLink: "查看物流轨迹 →",
    confirmDelivery: "确认已签收商品",
    deliveryConfirmed: "已确认签收，订单已完成。",
    afterSalesHeading: "售后服务（仅退款 / 退货退款 / 换货）",
    noCases: "当前订单暂无售后记录。",
    kindLabel: "售后类型",
    kindReturnRefund: "退货退款",
    kindRefundOnly: "仅退款",
    kindExchange: "换货（退回原件并关联补发单）",
    reasonLabel: "申请原因",
    lineLabel: "选择商品明细",
    qtyLabel: "退换数量",
    amountLabel: "申请退款金额（如 15.00）",
    noteLabel: "补充说明",
    submitRequest: "提交售后申请",
    submittedMsg: "售后申请已提交。",
    errAmount: "请输入带两位小数的正数退款金额（例如 15.00）。",
    errQty: "请输入不超过购买数量的正整数。",
    errSubmit: "售后提交失败，请检查可退数量、已付总额或登录状态。",
    errDelivery: "暂时无法确认签收，请刷新后重试。",
    replacementPrefix: "关联补发订单：",
  },
} as const

export default function OrderLifecyclePanel({
  order,
  locale = "en",
  apiBaseUrl,
  publishableKey,
}: {
  order: {
    id: string
    currency_code?: string
    items?: OrderItemLite[] | null
  }
  locale?: StoreLocale
  apiBaseUrl?: string
  publishableKey?: string
}) {
  const t = copy[locale]
  const envBase =
    typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_MEDUSA_BACKEND_URL : undefined
  const envKey =
    typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY : undefined
  const resolvedBase = (apiBaseUrl ?? envBase ?? "").replace(/\/+$/, "")
  const resolvedKey = publishableKey ?? envKey ?? ""
  const items = Array.isArray(order.items) ? order.items : []

  const [tracking, setTracking] = useState<TrackingSummary | null>(null)
  const [cases, setCases] = useState<AfterSalesCase[]>([])
  const [confirming, setConfirming] = useState(false)
  const [deliveryAlert, setDeliveryAlert] = useState<string | null>(null)

  const [kind, setKind] = useState<"return_refund" | "refund_only" | "exchange_rebook">(
    "return_refund"
  )
  const [reasonCode, setReasonCode] = useState("damaged")
  const [selectedLineId, setSelectedLineId] = useState(items[0]?.id ?? "")
  const [quantity, setQuantity] = useState("1")
  const [amountMajor, setAmountMajor] = useState("")
  const [reasonNote, setReasonNote] = useState("")
  const [draftKey, setDraftKey] = useState<string>(() => makeUuid())
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [formSuccess, setFormSuccess] = useState<string | null>(null)

  const confirmBusyRef = useRef(false)
  const submitBusyRef = useRef(false)
  const loadEpochRef = useRef(0)

  const headers = useCallback(
    (json = false): Record<string, string> => ({
      ...(resolvedKey ? { "x-publishable-api-key": resolvedKey } : {}),
      ...(json ? { "Content-Type": "application/json" } : {}),
    }),
    [resolvedKey]
  )

  const loadAll = useCallback(async () => {
    const version = ++loadEpochRef.current
    try {
      const [trackRes, casesRes] = await Promise.all([
        fetch(`${resolvedBase}/store/orders/${order.id}/tracking`, {
          method: "GET",
          headers: headers(),
          credentials: "include",
          cache: "no-store",
        }),
        fetch(`${resolvedBase}/store/orders/${order.id}/after-sales`, {
          method: "GET",
          headers: headers(),
          credentials: "include",
          cache: "no-store",
        }),
      ])
      if (version !== loadEpochRef.current) return
      if (
        trackRes.status === 401 ||
        trackRes.status === 403 ||
        casesRes.status === 401 ||
        casesRes.status === 403
      ) {
        setTracking(null)
        setCases([])
        return
      }
      if (trackRes.ok) {
        const data = (await trackRes.json()) as { tracking?: TrackingSummary }
        if (version !== loadEpochRef.current) return
        if (data.tracking) setTracking(data.tracking)
      }
      if (casesRes.ok) {
        const data = (await casesRes.json()) as { after_sales?: AfterSalesCase[] }
        if (version !== loadEpochRef.current) return
        if (Array.isArray(data.after_sales)) setCases(data.after_sales)
      }
    } catch {
      if (version !== loadEpochRef.current) return
    }
  }, [headers, order.id, resolvedBase])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const handleConfirmDelivery = async () => {
    if (confirmBusyRef.current) return
    confirmBusyRef.current = true
    setConfirming(true)
    setDeliveryAlert(null)
    try {
      const res = await fetch(`${resolvedBase}/store/orders/${order.id}/confirm-delivery`, {
        method: "POST",
        headers: headers(true),
        credentials: "include",
        body: JSON.stringify({}),
      })
      if (!res.ok) {
        setDeliveryAlert(t.errDelivery)
        return
      }
      const payload = (await res.json()) as { tracking?: TrackingSummary }
      if (payload.tracking) setTracking(payload.tracking)
      setDeliveryAlert(t.deliveryConfirmed)
    } catch {
      setDeliveryAlert(t.errDelivery)
    } finally {
      confirmBusyRef.current = false
      setConfirming(false)
    }
  }

  const handleSubmitAfterSales = async (event: FormEvent) => {
    event.preventDefault()
    if (submitBusyRef.current) return
    setFormError(null)
    setFormSuccess(null)

    const line = items.find((it) => it.id === selectedLineId) ?? items[0]
    const trimmedQty = quantity.trim()
    const parsedQty = /^[1-9]\d{0,3}$/.test(trimmedQty) ? Number(trimmedQty) : 0
    if (!line || !Number.isSafeInteger(parsedQty) || parsedQty < 1 || parsedQty > line.quantity) {
      setFormError(t.errQty)
      return
    }

    let minorAmount = "0"
    if (kind !== "exchange_rebook") {
      const parsedMinor = parseMajorToMinorString(amountMajor)
      if (!parsedMinor) {
        setFormError(t.errAmount)
        return
      }
      minorAmount = parsedMinor
    }

    submitBusyRef.current = true
    setSubmitting(true)
    try {
      const res = await fetch(`${resolvedBase}/store/orders/${order.id}/after-sales`, {
        method: "POST",
        headers: headers(true),
        credentials: "include",
        body: JSON.stringify({
          business_key: draftKey,
          kind,
          reason_code: reasonCode,
          reason_note: reasonNote.trim() || null,
          items: [{ line_item_id: line.id, quantity: parsedQty }],
          requested_amount_minor: minorAmount,
        }),
      })
      if (!res.ok) {
        if (res.status === 400 || res.status === 409) {
          setDraftKey(makeUuid())
        }
        setFormError(t.errSubmit)
        return
      }
      setDraftKey(makeUuid())
      setAmountMajor("")
      setReasonNote("")
      setFormSuccess(t.submittedMsg)
      await loadAll()
    } catch {
      setFormError(t.errSubmit)
    } finally {
      submitBusyRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <div className="mt-6 flex flex-col gap-8 border-t border-ui-border-base pt-6" data-testid="order-lifecycle-panel">
      <section className="flex flex-col gap-3" data-testid="order-tracking-section">
        <Heading level="h2" className="text-xl">
          {t.trackingHeading}
        </Heading>
        {tracking && (
          <Text className="text-sm text-ui-fg-subtle" data-testid="tracking-stage">
            {t.stageLabel}: {tracking.lifecycle_stage}
          </Text>
        )}

        {tracking && tracking.packages.length > 0 ? (
          <ul className="flex flex-col gap-2" data-testid="tracking-packages">
            {tracking.packages.map((pkg) => {
              const safeUrl = pkg.tracking_url ? safeStorefrontHref(pkg.tracking_url, "") : ""
              return (
                <li
                  key={`${pkg.fulfillment_id}-${pkg.tracking_number}`}
                  className="rounded border border-ui-border-base p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <Text className="text-sm font-medium">
                    {pkg.carrier ? `${pkg.carrier} · ` : ""}
                    {pkg.tracking_number}
                  </Text>
                  {safeUrl.startsWith("https://") && (
                    <a
                      href={safeUrl}
                      rel="noopener noreferrer"
                      target="_blank"
                      className="text-sm text-ui-fg-interactive hover:underline"
                      data-testid={`tracking-link-${pkg.tracking_number}`}
                    >
                      {t.trackLink}
                    </a>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <Text className="text-sm text-ui-fg-muted">{t.noPackages}</Text>
        )}

        {tracking?.can_confirm_delivery && (
          <div>
            <Button
              type="button"
              disabled={confirming}
              isLoading={confirming}
              onClick={() => void handleConfirmDelivery()}
              data-testid="confirm-delivery-btn"
            >
              {t.confirmDelivery}
            </Button>
          </div>
        )}

        {deliveryAlert && (
          <Text role="status" className="text-sm text-ui-fg-interactive" data-testid="delivery-alert">
            {deliveryAlert}
          </Text>
        )}
      </section>

      <section className="flex flex-col gap-4" data-testid="after-sales-section">
        <Heading level="h2" className="text-xl">
          {t.afterSalesHeading}
        </Heading>

        {cases.length === 0 ? (
          <Text className="text-sm text-ui-fg-muted">{t.noCases}</Text>
        ) : (
          <ul className="flex flex-col gap-2" data-testid="after-sales-list">
            {cases.map((item) => (
              <li
                key={item.id}
                className="rounded border border-ui-border-base p-3 flex flex-col gap-1"
                data-testid={`after-sales-card-${item.id}`}
              >
                <Text className="text-sm font-medium">
                  {item.id} · {item.kind} · {item.status} ·{" "}
                  {formatMinorDisplay(item.requested_amount_minor, item.currency_code)}
                </Text>
                {item.replacement_order_id && (
                  <Text className="text-xs text-ui-fg-interactive" data-testid={`replacement-link-${item.id}`}>
                    {t.replacementPrefix} {item.replacement_order_id}
                  </Text>
                )}
              </li>
            ))}
          </ul>
        )}

        {items.length > 0 && (
          <form
            onSubmit={(event) => void handleSubmitAfterSales(event)}
            className="grid grid-cols-1 gap-3 rounded border border-ui-border-base p-4 small:grid-cols-2"
            data-testid="after-sales-form"
          >
            <div className="flex flex-col gap-1">
              <Label htmlFor="as-kind-select">{t.kindLabel}</Label>
              <select
                id="as-kind-select"
                data-testid="as-kind"
                className="rounded border px-2 py-1.5 text-sm"
                value={kind}
                onChange={(event) => {
                  setKind(event.target.value as typeof kind)
                  setDraftKey(makeUuid())
                }}
              >
                <option value="return_refund">{t.kindReturnRefund}</option>
                <option value="refund_only">{t.kindRefundOnly}</option>
                <option value="exchange_rebook">{t.kindExchange}</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="as-reason-select">{t.reasonLabel}</Label>
              <select
                id="as-reason-select"
                data-testid="as-reason"
                className="rounded border px-2 py-1.5 text-sm"
                value={reasonCode}
                onChange={(event) => setReasonCode(event.target.value)}
              >
                <option value="damaged">Damaged / 破损</option>
                <option value="wrong_item">Wrong item / 发错货</option>
                <option value="quality_issue">Quality issue / 质量问题</option>
                <option value="size_mismatch">Specification mismatch / 规格不符</option>
                <option value="other">Other / 其他</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="as-line-select">{t.lineLabel}</Label>
              <select
                id="as-line-select"
                data-testid="as-line"
                className="rounded border px-2 py-1.5 text-sm"
                value={selectedLineId}
                onChange={(event) => setSelectedLineId(event.target.value)}
              >
                {items.map((line) => (
                  <option key={line.id} value={line.id}>
                    {line.title || line.id} (max {line.quantity})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="as-qty-input">{t.qtyLabel}</Label>
              <Input
                id="as-qty-input"
                data-testid="as-qty"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </div>

            {kind !== "exchange_rebook" && (
              <div className="flex flex-col gap-1">
                <Label htmlFor="as-amount-input">{t.amountLabel}</Label>
                <Input
                  id="as-amount-input"
                  data-testid="as-amount"
                  value={amountMajor}
                  onChange={(event) => setAmountMajor(event.target.value)}
                />
              </div>
            )}

            <div className="flex flex-col gap-1 small:col-span-2">
              <Label htmlFor="as-note-input">{t.noteLabel}</Label>
              <Textarea
                id="as-note-input"
                data-testid="as-note"
                value={reasonNote}
                onChange={(event) => setReasonNote(event.target.value)}
                rows={2}
              />
            </div>

            {formError && (
              <Text role="alert" className="text-sm text-ui-fg-error small:col-span-2" data-testid="as-error">
                {formError}
              </Text>
            )}
            {formSuccess && (
              <Text className="text-sm text-ui-fg-interactive small:col-span-2" data-testid="as-success">
                {formSuccess}
              </Text>
            )}

            <div className="small:col-span-2">
              <Button
                type="submit"
                disabled={submitting}
                isLoading={submitting}
                data-testid="as-submit"
              >
                {t.submitRequest}
              </Button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}
