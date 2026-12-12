/**
 * R-7 (订单全流程) unpaid order timeout cutoff & cancellation predicate checks.
 */
import {
  getUnpaidOrderCutoff,
  shouldCancelUnpaidOrder,
} from "../unpaid-order-timeout"

describe("getUnpaidOrderCutoff", () => {
  it("subtracts timeoutMinutes from now", () => {
    const now = new Date("2026-12-06T10:00:00.000Z")
    const cutoff = getUnpaidOrderCutoff(now, 30)
    expect(cutoff.toISOString()).toBe("2026-12-06T09:30:00.000Z")
  })
})

describe("shouldCancelUnpaidOrder", () => {
  const now = new Date("2026-12-06T10:00:00.000Z")
  const cutoff = getUnpaidOrderCutoff(now, 30) // 09:30:00.000Z

  it("returns true for a pending unpaid order older than cutoff", () => {
    expect(
      shouldCancelUnpaidOrder(
        {
          status: "pending",
          payment_status: "not_paid",
          created_at: "2026-12-06T09:29:59.000Z",
        },
        cutoff
      )
    ).toBe(true)

    expect(
      shouldCancelUnpaidOrder(
        {
          status: "pending",
          payment_status: "awaiting",
          created_at: new Date("2026-12-06T09:00:00.000Z"),
        },
        cutoff
      )
    ).toBe(true)

    expect(
      shouldCancelUnpaidOrder(
        {
          status: "pending",
          created_at: "2026-12-06T09:15:00.000Z",
        },
        cutoff
      )
    ).toBe(true)
  })

  it("returns false for a pending unpaid order newer than or equal to cutoff", () => {
    expect(
      shouldCancelUnpaidOrder(
        {
          status: "pending",
          payment_status: "not_paid",
          created_at: "2026-12-06T09:30:01.000Z",
        },
        cutoff
      )
    ).toBe(false)

    expect(
      shouldCancelUnpaidOrder(
        {
          status: "pending",
          payment_status: "awaiting",
          created_at: "2026-12-06T09:30:00.000Z",
        },
        cutoff
      )
    ).toBe(false)
  })

  it("returns false for captured or authorized orders older than cutoff", () => {
    expect(
      shouldCancelUnpaidOrder(
        {
          status: "pending",
          payment_status: "captured",
          created_at: "2026-12-06T08:00:00.000Z",
        },
        cutoff
      )
    ).toBe(false)

    expect(
      shouldCancelUnpaidOrder(
        {
          status: "pending",
          payment_status: "authorized",
          created_at: "2026-12-06T08:00:00.000Z",
        },
        cutoff
      )
    ).toBe(false)
  })

  it("returns false for non-pending orders even if unpaid and older than cutoff", () => {
    for (const status of ["canceled", "completed", "archived", "requires_action", undefined]) {
      expect(
        shouldCancelUnpaidOrder(
          {
            status,
            payment_status: "not_paid",
            created_at: "2026-12-06T08:00:00.000Z",
          },
          cutoff
        )
      ).toBe(false)
    }
  })

  it("returns false when order or created_at is missing or invalid", () => {
    expect(
      shouldCancelUnpaidOrder(
        {
          status: "pending",
          payment_status: "not_paid",
        },
        cutoff
      )
    ).toBe(false)

    expect(
      shouldCancelUnpaidOrder(
        {
          status: "pending",
          payment_status: "not_paid",
          created_at: "not-a-date",
        },
        cutoff
      )
    ).toBe(false)

    expect(
      shouldCancelUnpaidOrder(
        undefined as unknown as Parameters<typeof shouldCancelUnpaidOrder>[0],
        cutoff
      )
    ).toBe(false)
  })
})
