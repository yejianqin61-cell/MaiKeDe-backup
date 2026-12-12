/**
 * R-10 (销售报表) sales report aggregation checks.
 */
import { aggregateSalesReport } from "../sales-report"

describe("aggregateSalesReport", () => {
  it("returns zeroed metrics for an empty order list", () => {
    expect(aggregateSalesReport([])).toEqual({
      gross_sales: 0,
      order_count: 0,
      average_order_value: 0,
      refunded_total: 0,
      refund_rate: 0,
    })
  })

  it("aggregates gross_sales, order_count, average_order_value, refunded_total, and refund_rate", () => {
    const report = aggregateSalesReport([
      { status: "completed", total: 1000, refunded_total: 100 },
      { status: "pending", total: 500, refunded_total: 0 },
      { status: "completed", total: 500, refunded_total: 100 },
    ])

    expect(report).toEqual({
      gross_sales: 2000,
      order_count: 3,
      average_order_value: 666.67,
      refunded_total: 200,
      refund_rate: 0.1,
    })
  })

  it("excludes canceled orders from all aggregated metrics", () => {
    const report = aggregateSalesReport([
      { status: "completed", total: 400, refunded_total: 40 },
      { status: "canceled", total: 9999, refunded_total: 9999 },
      { status: "archived", total: 600, refunded_total: 60 },
    ])

    expect(report).toEqual({
      gross_sales: 1000,
      order_count: 2,
      average_order_value: 500,
      refunded_total: 100,
      refund_rate: 0.1,
    })
  })

  it("returns zeroed metrics when all orders are canceled", () => {
    expect(
      aggregateSalesReport([
        { status: "canceled", total: 250, refunded_total: 250 },
        { status: "canceled", total: 100, refunded_total: 0 },
      ])
    ).toEqual({
      gross_sales: 0,
      order_count: 0,
      average_order_value: 0,
      refunded_total: 0,
      refund_rate: 0,
    })
  })

  it("rounds average_order_value to 2 decimals and refund_rate to 4 decimals", () => {
    const report = aggregateSalesReport([
      { status: "completed", total: 100, refunded_total: 10 },
      { status: "completed", total: 100, refunded_total: 10 },
      { status: "completed", total: 100, refunded_total: 0 },
    ])

    expect(report).toEqual({
      gross_sales: 300,
      order_count: 3,
      average_order_value: 100,
      refunded_total: 20,
      refund_rate: 0.0667,
    })
  })

  it("defaults missing total and refunded_total to 0 and avoids division by zero when gross_sales is 0", () => {
    const report = aggregateSalesReport([
      { status: "pending" },
      { total: 0, refunded_total: 0 },
    ])

    expect(report).toEqual({
      gross_sales: 0,
      order_count: 2,
      average_order_value: 0,
      refunded_total: 0,
      refund_rate: 0,
    })
  })
})
