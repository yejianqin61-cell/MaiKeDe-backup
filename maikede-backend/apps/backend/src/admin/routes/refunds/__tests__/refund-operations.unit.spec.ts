import { createRefundSubmission, refundActions } from "../refund-operations"

const draft = { payment_id: "pay_fixture", amount: "5.00", note: "operator note" }

function fixture() {
  const records = new Map<string, string>()
  const storage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => { records.set(key, value) },
    removeItem: (key: string) => { records.delete(key) },
  }
  const uuid = jest.fn()
    .mockReturnValueOnce("00000000-0000-4000-8000-000000000001")
    .mockReturnValueOnce("00000000-0000-4000-8000-000000000002")
  return { records, storage, uuid }
}

it("joins duplicate submits before the browser can re-render", async () => {
  const { storage, uuid } = fixture()
  const send = jest.fn().mockResolvedValue({ intent: { id: "rfi_fixture" } })
  const submit = createRefundSubmission(send, { storage, uuid })
  const first = submit(draft)
  const second = submit({ ...draft })
  expect(first).toBe(second)
  await expect(first).resolves.toEqual({ intent: { id: "rfi_fixture" } })
  expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith({ ...draft, business_key: "00000000-0000-4000-8000-000000000001" })
})

it("reuses an ambiguous request identity after a page reload without storing the note", async () => {
  const { records, storage, uuid } = fixture()
  const firstSend = jest.fn().mockRejectedValue(new Error("Connection lost"))
  await expect(createRefundSubmission(firstSend, { storage, uuid })(draft)).rejects.toThrow("Connection lost")
  expect(JSON.stringify([...records.values()])).not.toContain(draft.note)
  const retrySend = jest.fn().mockResolvedValue({ intent: { id: "rfi_fixture" } })
  const retry = createRefundSubmission(retrySend, { storage, uuid })
  await retry(draft)
  expect(retrySend.mock.calls[0][0].business_key).toBe(firstSend.mock.calls[0][0].business_key)
  await retry({ ...draft, amount: "6.00" })
  expect(retrySend.mock.calls[1][0].business_key).not.toBe(retrySend.mock.calls[0][0].business_key)
  expect(records.size).toBe(0)
})

it("lets an operator correct a definitively rejected new payment without forgetting an ambiguous one", async () => {
  const { storage, uuid } = fixture()
  const rejected = Object.assign(new Error("Payment not found"), { status: 404 })
  const send = jest.fn().mockRejectedValueOnce(rejected).mockRejectedValueOnce(new Error("Connection lost"))
  const submit = createRefundSubmission(send, { storage, uuid })
  await expect(submit(draft)).rejects.toBe(rejected)
  await expect(submit({ ...draft, payment_id: "pay_corrected" })).rejects.toThrow("Connection lost")
  const reopened = createRefundSubmission(jest.fn().mockRejectedValue(rejected), { storage, uuid })
  await expect(reopened({ ...draft, payment_id: "pay_corrected" })).rejects.toBe(rejected)
  await expect(reopened(draft)).rejects.toThrow(/previous payment/i)
})

it.each([401, 403])("releases a first permission refusal %s without discarding an ambiguous draft", async (status) => {
  const { records, storage, uuid } = fixture()
  const forbidden = Object.assign(new Error("Access denied"), { status })
  const send = jest.fn().mockRejectedValueOnce(forbidden).mockRejectedValueOnce(new Error("Connection lost")).mockRejectedValueOnce(forbidden)
  const submit = createRefundSubmission(send, { storage, uuid })
  await expect(submit(draft)).rejects.toBe(forbidden)
  expect(records.size).toBe(0)
  const changed = { ...draft, amount: "6.00" }
  await expect(submit(changed)).rejects.toThrow("Connection lost")
  await expect(submit(changed)).rejects.toBe(forbidden)
  expect(records.size).toBe(1)
  expect(send.mock.calls[1][0].business_key).not.toBe(send.mock.calls[0][0].business_key)
  expect(send.mock.calls[2][0].business_key).toBe(send.mock.calls[1][0].business_key)
  await expect(submit(draft)).rejects.toThrow(/previous payment/i)
})

it("never exposes execution or release in unknown or dispatched states", () => {
  const now = Date.parse("2026-12-10T00:00:00Z")
  expect(refundActions("prepared", null, now)).toEqual(["execute", "cancel"])
  expect(refundActions("unknown", null, now)).toEqual(["reconcile"])
  expect(refundActions("dispatching", "2026-12-10T00:00:01Z", now)).toEqual([])
  expect(refundActions("dispatching", "invalid", now)).toEqual([])
  expect(refundActions("dispatching", "2026-12-10T00:00:00Z", now)).toEqual(["reconcile"])
  expect(refundActions("succeeded", null, now)).toEqual([])
  expect(refundActions("cancelled", null, now)).toEqual([])
})
