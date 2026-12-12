import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Heading, Input, Label, Table, Text, Textarea } from "@medusajs/ui"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  adminSdkClient,
  extractAdminStatus,
  formatAdminDate,
  isAdminAccessDenied,
} from "../../lib/operator-request"

type AfterSalesStatus =
  | "requested"
  | "approved"
  | "received_restocked"
  | "completed"
  | "rejected"

type AfterSalesKind = "refund_only" | "return_refund" | "exchange_rebook"

type AdminAfterSalesCase = {
  id: string
  order_id: string
  customer_id: string
  kind: AfterSalesKind
  reason_code: string
  reason_note: string | null
  requested_amount_minor: string
  currency_code: "usd" | "eur"
  status: AfterSalesStatus
  restocked_at: string | null
  refund_intent_id: string | null
  replacement_order_id: string | null
  operator_note: string | null
  created_at: string
}

type ListResponse = {
  after_sales: AdminAfterSalesCase[]
  count: number
}

const endpoint = "/admin/after-sales"

const statusBadges: Record<
  AfterSalesStatus,
  { label: string; color: "orange" | "blue" | "green" | "grey" }
> = {
  requested: { label: "Requested", color: "orange" },
  approved: { label: "Approved", color: "blue" },
  received_restocked: { label: "Restocked", color: "blue" },
  completed: { label: "Completed", color: "green" },
  rejected: { label: "Rejected", color: "grey" },
}

function formatMinor(minor: string, currency: string): string {
  if (!/^\d+$/.test(minor)) return `${currency.toUpperCase()} —`
  const cents = BigInt(minor)
  const whole = cents / 100n
  const frac = (cents % 100n).toString().padStart(2, "0")
  return `${currency.toUpperCase()} ${whole}.${frac}`
}

const AfterSalesPage = () => {
  const [cases, setCases] = useState<AdminAfterSalesCase[]>([])
  const [selected, setSelected] = useState<AdminAfterSalesCase | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [actionAlert, setActionAlert] = useState<string | null>(null)

  const [operatorNote, setOperatorNote] = useState("")
  const [refundIntentId, setRefundIntentId] = useState("")
  const [replacementOrderId, setReplacementOrderId] = useState("")

  const listEpoch = useRef(0)
  const accessEpoch = useRef(0)
  const actionActive = useRef(false)
  const readDenied = useRef(false)

  const denyRead = useCallback(() => {
    listEpoch.current += 1
    accessEpoch.current += 1
    readDenied.current = true
    setCases([])
    setSelected(null)
    setOperatorNote("")
    setRefundIntentId("")
    setReplacementOrderId("")
    setActionAlert(null)
    setLoading(false)
    setListError("Your session or permissions do not allow reading after-sales cases.")
  }, [])

  const loadCases = useCallback(async () => {
    const version = ++listEpoch.current
    setLoading(true)
    try {
      const response = await adminSdkClient.fetch<ListResponse>(endpoint, {
        query: { limit: "25", offset: "0" },
      })
      if (version !== listEpoch.current) return
      readDenied.current = false
      setCases(response.after_sales)
      setSelected((prev) =>
        prev ? (response.after_sales.find((row) => row.id === prev.id) ?? null) : null
      )
      setListError(null)
    } catch (error) {
      if (version !== listEpoch.current) return
      if (isAdminAccessDenied(error)) {
        denyRead()
      } else {
        setListError("After-sales cases could not be loaded.")
      }
    } finally {
      if (version === listEpoch.current) setLoading(false)
    }
  }, [denyRead])

  useEffect(() => {
    void loadCases()
  }, [loadCases])

  const selectCase = (item: AdminAfterSalesCase) => {
    if (readDenied.current) return
    setSelected(item)
    setOperatorNote(item.operator_note ?? "")
    setRefundIntentId(item.refund_intent_id ?? "")
    setReplacementOrderId(item.replacement_order_id ?? "")
    setActionAlert(null)
  }

  const dispatchTransition = async (payload: Record<string, unknown>) => {
    if (!selected || actionActive.current || readDenied.current) return
    actionActive.current = true
    setBusy(true)
    setActionAlert(null)
    const epochAtStart = accessEpoch.current
    try {
      const res = await adminSdkClient.fetch<{ after_sales_request: AdminAfterSalesCase }>(
        `${endpoint}/${selected.id}/transition`,
        {
          method: "POST",
          body: payload,
        }
      )
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      setSelected(res.after_sales_request)
      await loadCases()
    } catch (error) {
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      const status = extractAdminStatus(error)
      if (status === 401) {
        denyRead()
        return
      }
      if (status === 403) {
        setActionAlert("Your permissions do not allow updating after-sales cases.")
      } else if (status === 409) {
        setActionAlert(
          "State or settlement mismatch: check warehouse restock, settled refund intent, or replacement order."
        )
      } else {
        setActionAlert("Check operator note, refund intent ID, or replacement order ID.")
      }
    } finally {
      actionActive.current = false
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 p-6">
      <Container className="flex flex-col gap-4 p-6">
        <div className="flex items-center justify-between">
          <div>
            <Heading level="h1">After-Sales & Returns</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Manage return approvals, single-pass warehouse inventory restock, refund linking, and exchange orders.
            </Text>
          </div>
          <Button size="small" variant="secondary" disabled={busy} onClick={() => void loadCases()}>
            Refresh cases
          </Button>
        </div>

        {listError && (
          <Text role="alert" size="small">
            {listError}
          </Text>
        )}
        {loading && (
          <Text role="status" size="small">
            Loading after-sales cases…
          </Text>
        )}
        {!loading && !listError && cases.length === 0 && (
          <Text size="small">No after-sales cases recorded.</Text>
        )}

        {cases.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Case</Table.HeaderCell>
                  <Table.HeaderCell>Order</Table.HeaderCell>
                  <Table.HeaderCell>Type</Table.HeaderCell>
                  <Table.HeaderCell>Amount</Table.HeaderCell>
                  <Table.HeaderCell>Status</Table.HeaderCell>
                  <Table.HeaderCell>Action</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {cases.map((item) => (
                  <Table.Row key={item.id}>
                    <Table.Cell>{item.id}</Table.Cell>
                    <Table.Cell>{item.order_id}</Table.Cell>
                    <Table.Cell>{item.kind}</Table.Cell>
                    <Table.Cell>
                      {formatMinor(item.requested_amount_minor, item.currency_code)}
                    </Table.Cell>
                    <Table.Cell>
                      <Badge color={statusBadges[item.status].color}>
                        {statusBadges[item.status].label}
                      </Badge>
                    </Table.Cell>
                    <Table.Cell>
                      <Button
                        size="small"
                        variant="secondary"
                        disabled={busy}
                        aria-label={`Inspect case ${item.id}`}
                        onClick={() => selectCase(item)}
                      >
                        Inspect
                      </Button>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </div>
        )}
      </Container>

      {selected && (
        <Container aria-label="Selected after-sales case" className="flex flex-col gap-4 p-6">
          <Heading level="h2">Case {selected.id}</Heading>
          <Text size="small">
            Order: {selected.order_id} · Type: {selected.kind} · Reason: {selected.reason_code} · Restocked:{" "}
            {formatAdminDate(selected.restocked_at)}
          </Text>
          {actionAlert && (
            <Text role="alert" size="small">
              {actionAlert}
            </Text>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="after-sales-note">Operator note</Label>
            <Textarea
              id="after-sales-note"
              value={operatorNote}
              onChange={(event) => setOperatorNote(event.target.value)}
              rows={2}
            />
          </div>

          {selected.kind !== "exchange_rebook" && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="after-sales-refund-intent">Settled Refund Intent ID (rfi_...)</Label>
              <Input
                id="after-sales-refund-intent"
                value={refundIntentId}
                onChange={(event) => setRefundIntentId(event.target.value)}
              />
            </div>
          )}

          {selected.kind === "exchange_rebook" && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="after-sales-replacement-order">Replacement Order ID (order_...)</Label>
              <Input
                id="after-sales-replacement-order"
                value={replacementOrderId}
                onChange={(event) => setReplacementOrderId(event.target.value)}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {selected.status === "requested" && (
              <Button
                disabled={busy}
                onClick={() =>
                  void dispatchTransition({
                    action: "approve",
                    operator_note: operatorNote.trim() || null,
                  })
                }
              >
                Approve request
              </Button>
            )}

            {selected.status === "approved" && selected.kind !== "refund_only" && (
              <Button
                disabled={busy}
                onClick={() =>
                  void dispatchTransition({
                    action: "receive_and_restock",
                    operator_note: operatorNote.trim() || null,
                  })
                }
              >
                Confirm return & restock
              </Button>
            )}

            {((selected.kind === "refund_only" && selected.status === "approved") ||
              (selected.kind !== "refund_only" && selected.status === "received_restocked")) && (
              <Button
                disabled={busy}
                onClick={() =>
                  void dispatchTransition({
                    action: "complete",
                    refund_intent_id:
                      selected.kind === "exchange_rebook" ? null : refundIntentId.trim() || null,
                    replacement_order_id:
                      selected.kind === "exchange_rebook"
                        ? replacementOrderId.trim() || null
                        : null,
                    operator_note: operatorNote.trim() || null,
                  })
                }
              >
                Complete case
              </Button>
            )}

            {(selected.status === "requested" || selected.status === "approved") && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void dispatchTransition({
                    action: "reject",
                    operator_note: operatorNote.trim(),
                  })
                }
              >
                Reject request
              </Button>
            )}
          </div>
        </Container>
      )}
    </div>
  )
}

export const config = defineRouteConfig({
  label: "After-Sales",
  permissions: ["refund:read"],
})

export default AfterSalesPage
