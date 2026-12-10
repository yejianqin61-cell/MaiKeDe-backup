import { defineRouteConfig } from "@medusajs/admin-sdk"
import Medusa from "@medusajs/js-sdk"
import { Badge, Button, Container, Heading, Input, Label, Table, Text, Textarea } from "@medusajs/ui"
import { useCallback, useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import { createRefundSubmission, formatRefundAmount, isRefundAccessDenied, readRefundDraft, refundActions, refundRequestStatus } from "./refund-operations"
import type { RefundAction, RefundDraft, RefundStatus } from "./refund-operations"

const client = new Medusa({ baseUrl: "/", auth: { type: "session" } }).client
const endpoint = "/admin/refund-intents"
const pageSize = 25
const paymentIdPattern = /^pay_[A-Za-z0-9_-]{1,128}$/
const refundIdPattern = /^[A-Za-z0-9_-]{1,128}$/
const amountPattern = /^(?:0|[1-9][0-9]{0,15})\.[0-9]{2}$/

type RefundIntent = {
  id: string
  payment_id: string
  amount_minor: string
  currency_code: "usd" | "eur"
  status: RefundStatus
  created_at: string
  updated_at: string
  note: string | null
  external_refund_id: string | null
  dispatch_expires_at: string | null
}

type IntentResponse = { intent: RefundIntent }
type ListResponse = { intents: RefundIntent[]; count: number }
const statuses: Record<RefundStatus, { label: string; color: "blue" | "orange" | "grey" | "green" }> = {
  prepared: { label: "Prepared", color: "blue" },
  dispatching: { label: "Dispatching", color: "orange" },
  unknown: { label: "Needs reconciliation", color: "orange" },
  succeeded: { label: "Refunded", color: "green" },
  cancelled: { label: "Cancelled", color: "grey" },
}

function sessionStorageOrUndefined() {
  try {
    return globalThis.sessionStorage
  } catch {
    return undefined
  }
}

function actionMessage(action: "prepare" | RefundAction, error: unknown): string {
  const status = refundRequestStatus(error)
  if (status === 401 || status === 403) return "Your session or permissions do not allow this refund action."
  if (action === "prepare" && error instanceof Error && error.message.startsWith("Retry the previous payment")) return error.message
  if (action === "prepare" && (status === 400 || status === 404)) return "Check that the payment exists and enter a positive amount with two decimal places."
  if (action === "reconcile" && status === 409) return "The evidence did not match, or another operation is in progress. The amount remains reserved."
  if (status === 409) return "The payment or intent has changed. Refresh its status before continuing."
  return "The outcome could not be confirmed. Refresh the refund status before retrying."
}

function displayDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "Unavailable" : date.toLocaleString()
}

const RefundsPage = () => {
  const [intents, setIntents] = useState<RefundIntent[]>([])
  const [selected, setSelected] = useState<RefundIntent | null>(null)
  const [count, setCount] = useState(0)
  const [offset, setOffset] = useState(0)
  const [filter, setFilter] = useState("")
  const [filterInput, setFilterInput] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [evidence, setEvidence] = useState("")
  const [form, setForm] = useState<RefundDraft>(() => {
    const draft = readRefundDraft(sessionStorageOrUndefined())
    return { payment_id: draft?.payment_id ?? "", amount: draft?.amount ?? "", note: "" }
  })
  const [prepare] = useState(() => createRefundSubmission(
    (body) => client.fetch<IntentResponse>(endpoint, { method: "POST", body }),
    { storage: sessionStorageOrUndefined() },
  ))
  const actionActive = useRef(false)
  const listEpoch = useRef(0)
  const detailEpoch = useRef(0)
  const accessEpoch = useRef(0)
  const readDenied = useRef(false)

  const denyRead = useCallback(() => {
    listEpoch.current += 1
    detailEpoch.current += 1
    accessEpoch.current += 1
    readDenied.current = true
    setIntents([])
    setCount(0)
    setSelected(null)
    setEvidence("")
    setConfirming(false)
    setMessage(null)
    setLoading(false)
    setListError("Your session or permissions do not allow reading refunds.")
  }, [])

  const load = useCallback(async () => {
    const version = ++listEpoch.current
    setLoading(true)
    try {
      const response = await client.fetch<ListResponse>(endpoint, {
        query: { limit: pageSize, offset, ...(filter ? { payment_id: filter } : {}) },
      })
      if (version !== listEpoch.current) return
      readDenied.current = false
      setIntents(response.intents)
      setCount(response.count)
      setSelected((previous) => previous ? response.intents.find(({ id }) => id === previous.id) ?? previous : null)
      setListError(null)
    } catch (error) {
      if (version !== listEpoch.current) return
      if (isRefundAccessDenied(error)) denyRead()
      else setListError("Refunds could not be loaded. Refresh to try again.")
    } finally {
      if (version === listEpoch.current) setLoading(false)
    }
  }, [denyRead, filter, offset])

  useEffect(() => {
    void load()
    return () => { listEpoch.current += 1 }
  }, [load])

  function choose(intent: RefundIntent) {
    detailEpoch.current += 1
    setSelected(intent)
    setEvidence(intent.external_refund_id ?? "")
    setMessage(null)
    setConfirming(false)
  }

  async function act(action: "prepare" | RefundAction, run: () => Promise<IntentResponse>) {
    if (actionActive.current) return
    actionActive.current = true
    const accessAtStart = accessEpoch.current
    listEpoch.current += 1
    detailEpoch.current += 1
    setBusy(true)
    setLoading(false)
    setMessage(null)
    try {
      const { intent } = await run()
      if (action === "prepare") setForm({ payment_id: "", amount: "", note: "" })
      if (accessAtStart === accessEpoch.current && !readDenied.current) {
        choose(intent)
        if (intent.status === "unknown") setMessage("The refund is not confirmed. The amount remains reserved; do not send another refund.")
      }
      void load()
    } catch (error) {
      setMessage(actionMessage(action, error))
      void load()
    } finally {
      actionActive.current = false
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const payment_id = form.payment_id.trim()
    const amount = form.amount.trim()
    if (!paymentIdPattern.test(payment_id) || !amountPattern.test(amount) || amount === "0.00") {
      setMessage("Enter a payment ID and a positive amount with two decimal places.")
      return
    }
    void act("prepare", () => prepare({ payment_id, amount, note: form.note?.trim() || undefined }))
  }

  function changeFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = filterInput.trim()
    if (input && !paymentIdPattern.test(input)) {
      setListError("Enter a payment ID starting with pay_.")
      return
    }
    setOffset(0)
    setFilter(input)
    setListError(null)
  }

  function mutate(action: RefundAction) {
    if (!selected || !refundActions(selected.status, selected.dispatch_expires_at).includes(action)) return
    const id = selected.id
    const refundId = evidence.trim()
    if (action === "reconcile" && !refundIdPattern.test(refundId)) {
      setMessage("Enter a PayPal refund ID, not a URL.")
      return
    }
    void act(action, () => client.fetch<IntentResponse>(`${endpoint}/${encodeURIComponent(id)}/${action}`, {
      method: "POST", body: action === "reconcile" ? { refund_id: refundId } : {},
    }))
  }

  const actions = selected ? refundActions(selected.status, selected.dispatch_expires_at) : []

  return (
    <div className="flex flex-col gap-y-4">
      <Container className="flex flex-col gap-y-4">
        <div>
          <Heading level="h1">Refunds</Heading>
          <Text size="small" className="text-ui-fg-subtle">Prepare a refund against a verified PayPal payment. Preparation reserves funds without sending them.</Text>
        </div>
        <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><Label htmlFor="refund-payment">Payment ID</Label><Input id="refund-payment" value={form.payment_id} onChange={(event) => setForm({ ...form, payment_id: event.target.value })} required disabled={busy} placeholder="pay_…" /></div>
          <div><Label htmlFor="refund-amount">Amount in the payment currency</Label><Input id="refund-amount" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} required disabled={busy} inputMode="decimal" placeholder="5.00" /></div>
          <div className="sm:col-span-2"><Label htmlFor="refund-note">Note (optional)</Label><Textarea id="refund-note" value={form.note ?? ""} onChange={(event) => setForm({ ...form, note: event.target.value })} maxLength={500} disabled={busy} /></div>
          <div><Button type="submit" disabled={busy}>Prepare refund</Button></div>
        </form>
        {message && <Text role="status" size="small" className="text-ui-fg-subtle">{message}</Text>}
      </Container>

      {selected && (
        <Container className="flex flex-col gap-y-3" aria-label="Selected refund">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Heading level="h2">{formatRefundAmount(selected.amount_minor, selected.currency_code)}</Heading>
            <Badge color={statuses[selected.status].color}>{statuses[selected.status].label}</Badge>
          </div>
          <Text size="small">Payment: {selected.payment_id}</Text>
          <Text size="small">Intent: {selected.id}</Text>
          {selected.note && <Text size="small">Note: {selected.note}</Text>}
          {selected.external_refund_id && <Text size="small">PayPal refund ID: {selected.external_refund_id}</Text>}
          {actions.includes("execute") && (
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={busy} onClick={() => confirming ? mutate("execute") : setConfirming(true)}>{confirming ? "Confirm and send refund" : "Execute refund"}</Button>
              <Button variant="secondary" disabled={busy} onClick={() => mutate("cancel")}>Cancel reservation</Button>
            </div>
          )}
          {actions.includes("reconcile") && (
            <form className="flex flex-col gap-y-2" onSubmit={(event) => { event.preventDefault(); mutate("reconcile") }}>
              <Text size="small" className="text-ui-fg-subtle">The amount remains reserved. Verify a PayPal refund already recorded by the gateway; this will not send another refund.</Text>
              <Label htmlFor="refund-evidence">PayPal refund ID</Label>
              <Input id="refund-evidence" value={evidence} onChange={(event) => setEvidence(event.target.value)} disabled={busy} required />
              <div><Button type="submit" variant="secondary" disabled={busy}>Verify existing refund</Button></div>
            </form>
          )}
          {selected.status === "dispatching" && actions.length === 0 && <Text size="small">A refund attempt is in progress. Refresh to check its status.</Text>}
          <div><Button variant="secondary" disabled={busy} onClick={async () => {
            const version = ++detailEpoch.current
            try {
              const response = await client.fetch<IntentResponse>(`${endpoint}/${encodeURIComponent(selected.id)}`)
              if (version === detailEpoch.current && !readDenied.current) choose(response.intent)
            } catch (error) {
              if (version !== detailEpoch.current) return
              if (isRefundAccessDenied(error)) denyRead()
              else setMessage("Could not refresh this refund. Try refreshing the list.")
            }
          }}>Refresh selected status</Button></div>
        </Container>
      )}

      <Container className="flex flex-col gap-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Heading level="h2">Refund intents</Heading>
          <form onSubmit={changeFilter} className="flex items-end gap-2">
            <div><Label htmlFor="refund-filter">Filter by payment ID</Label><Input id="refund-filter" value={filterInput} onChange={(event) => setFilterInput(event.target.value)} /></div>
            <Button type="submit" variant="secondary">Filter</Button>
            <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>Refresh list</Button>
          </form>
        </div>
        {listError && <Text role="alert" size="small">{listError}</Text>}
        {loading && <Text role="status" size="small">Loading refund intents…</Text>}
        {!loading && !listError && intents.length === 0 && <Text size="small">No matching refund intents.</Text>}
        {intents.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <Table.Header><Table.Row><Table.HeaderCell>Payment</Table.HeaderCell><Table.HeaderCell>Amount</Table.HeaderCell><Table.HeaderCell>Status</Table.HeaderCell><Table.HeaderCell>Updated</Table.HeaderCell><Table.HeaderCell>Action</Table.HeaderCell></Table.Row></Table.Header>
              <Table.Body>{intents.map((intent) => (
                <Table.Row key={intent.id}>
                  <Table.Cell>{intent.payment_id}</Table.Cell>
                  <Table.Cell>{formatRefundAmount(intent.amount_minor, intent.currency_code)}</Table.Cell>
                  <Table.Cell><Badge color={statuses[intent.status].color}>{statuses[intent.status].label}</Badge></Table.Cell>
                  <Table.Cell>{displayDate(intent.updated_at)}</Table.Cell>
                  <Table.Cell><Button size="small" variant="secondary" disabled={busy} aria-label={`View refund ${intent.id}`} onClick={() => choose(intent)}>View</Button></Table.Cell>
                </Table.Row>
              ))}</Table.Body>
            </Table>
          </div>
        )}
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Previous</Button>
          <Button variant="secondary" disabled={loading || offset + pageSize >= count || offset >= 1000} onClick={() => setOffset(offset + pageSize)}>Next</Button>
        </div>
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({ label: "Refunds", permissions: ["refund:read"] })

export default RefundsPage
