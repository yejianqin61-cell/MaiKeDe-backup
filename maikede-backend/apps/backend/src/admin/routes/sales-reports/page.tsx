import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Heading, Input, Label, Table, Text } from "@medusajs/ui"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  adminSdkClient,
  isAdminAccessDenied,
} from "../../lib/operator-request"

type ReportCurrency = "usd" | "eur"
type ReportGranularity = "day" | "week" | "month"

type SalesTimeBucket = {
  bucket_key: string
  order_count: number
  gross_captured_minor: string
  refunded_minor: string
  net_sales_minor: string
  average_order_value_minor: string
  refund_rate_bps: number
}

type SalesOrderReconciliationRow = {
  order_id: string
  created_at: string
  local_date: string
  bucket_key: string
  currency_code: ReportCurrency
  merchant_id: string
  is_single_merchant: boolean
  gross_captured_minor: string
  refunded_minor: string
  net_sales_minor: string
}

type CurrencySalesLedger = {
  currency_code: ReportCurrency
  order_count: number
  canceled_order_count: number
  unpaid_order_count: number
  gross_captured_minor: string
  refunded_minor: string
  net_sales_minor: string
  over_refunded_minor: string
  average_order_value_minor: string
  refund_rate_bps: number
  buckets: SalesTimeBucket[]
  reconciliation_orders: SalesOrderReconciliationRow[]
}

type CompiledSalesReport = {
  attribution: "order_cohort"
  granularity: ReportGranularity
  timezone: string
  filters: {
    from: string | null
    to: string | null
    currency_code: ReportCurrency | null
    merchant_id: string | null
    site: string | null
  }
  ledgers: Record<ReportCurrency, CurrencySalesLedger>
  active_currencies: ReportCurrency[]
  anomalies: Array<{ order_id: string; kind: string; detail: string }>
}

type SalesReportResponse = {
  report_scope: "platform" | "merchant"
  report: CompiledSalesReport
}

function formatMinor(minor: string, currency: ReportCurrency): string {
  if (!/^(?:0|[1-9]\d*)$/.test(minor)) {
    return `${currency.toUpperCase()} —`
  }
  const value = BigInt(minor)
  const whole = value / 100n
  const cents = (value % 100n).toString().padStart(2, "0")
  return `${currency.toUpperCase()} ${whole.toString()}.${cents}`
}

function formatBps(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return "0.00%"
  return `${(bps / 100).toFixed(2)}%`
}

const SalesReportsPage = () => {
  const [reportScope, setReportScope] = useState<"platform" | "merchant" | null>(null)
  const [report, setReport] = useState<CompiledSalesReport | null>(null)
  const [fromDate, setFromDate] = useState("2026-12-01")
  const [toDate, setToDate] = useState("2026-12-31")
  const [granularity, setGranularity] = useState<ReportGranularity>("day")
  const [timezone, setTimezone] = useState("UTC")
  const [currencyFilter, setCurrencyFilter] = useState<"" | ReportCurrency>("")
  const [merchantFilter, setMerchantFilter] = useState("")
  const [loading, setLoading] = useState(true)
  const [accessDenied, setAccessDenied] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const loadEpochRef = useRef(0)
  const inFlightRef = useRef(false)

  const wipeSensitiveReportState = useCallback(() => {
    setReport(null)
    setReportScope(null)
  }, [])

  const fetchReport = useCallback(
    async (params: {
      from: string
      to: string
      granularity: ReportGranularity
      timezone: string
      currency: "" | ReportCurrency
      merchant: string
      allowConcurrentReload?: boolean
    }) => {
      if (!params.allowConcurrentReload && inFlightRef.current) {
        return
      }
      inFlightRef.current = true
      const epoch = ++loadEpochRef.current
      setLoading(true)
      setErrorMessage(null)

      const qs = new URLSearchParams()
      if (params.from.trim()) qs.set("from", params.from.trim())
      if (params.to.trim()) qs.set("to", params.to.trim())
      qs.set("granularity", params.granularity)
      if (params.timezone.trim()) qs.set("timezone", params.timezone.trim())
      if (params.currency) qs.set("currency_code", params.currency)
      if (params.merchant.trim()) qs.set("merchant_id", params.merchant.trim())

      try {
        const res = await adminSdkClient.fetch<SalesReportResponse>(
          `/admin/reports/sales?${qs.toString()}`,
          { method: "GET" }
        )
        if (epoch !== loadEpochRef.current) return
        setAccessDenied(false)
        setReportScope(res.report_scope)
        setReport(res.report)
      } catch (err) {
        if (epoch !== loadEpochRef.current) return
        if (isAdminAccessDenied(err)) {
          loadEpochRef.current += 1
          wipeSensitiveReportState()
          setAccessDenied(true)
          setLoading(false)
          inFlightRef.current = false
          setErrorMessage("Access denied: sales report read permission was revoked or is missing.")
        } else {
          setErrorMessage(
            err instanceof Error && err.message ? err.message : "Failed to load sales report"
          )
        }
      } finally {
        if (epoch === loadEpochRef.current) {
          setLoading(false)
          inFlightRef.current = false
        }
      }
    },
    [wipeSensitiveReportState]
  )

  useEffect(() => {
    void fetchReport({
      from: "2026-12-01",
      to: "2026-12-31",
      granularity: "day",
      timezone: "UTC",
      currency: "",
      merchant: "",
      allowConcurrentReload: true,
    })
  }, [fetchReport])

  const handleApplyFilters = () => {
    void fetchReport({
      from: fromDate,
      to: toDate,
      granularity,
      timezone,
      currency: currencyFilter,
      merchant: reportScope === "platform" ? merchantFilter : "",
    })
  }

  const visibleCurrencies: ReportCurrency[] = currencyFilter
    ? [currencyFilter]
    : ["usd", "eur"]

  return (
    <div className="flex flex-col gap-y-4" data-testid="sales-reports-page">
      <Container>
        <div className="flex items-center justify-between mb-4">
          <div>
            <Heading level="h1">Sales & Refund Reconciliation Reports</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Exact per-currency minor-unit ledger over verified captures and settled refunds.
            </Text>
          </div>
          <div className="flex items-center gap-x-2">
            {reportScope && (
              <Badge
                color={reportScope === "platform" ? "blue" : "green"}
                data-testid="sales-report-scope-badge"
              >
                {reportScope === "platform"
                  ? "Platform Scope (All Merchants)"
                  : "Merchant Scope (merch_maikede_self)"}
              </Badge>
            )}
            <Button
              size="small"
              variant="secondary"
              onClick={() =>
                void fetchReport({
                  from: fromDate,
                  to: toDate,
                  granularity,
                  timezone,
                  currency: currencyFilter,
                  merchant: reportScope === "platform" ? merchantFilter : "",
                  allowConcurrentReload: true,
                })
              }
              data-testid="sales-report-refresh-btn"
            >
              Refresh
            </Button>
          </div>
        </div>

        {errorMessage && (
          <Text className="text-ui-fg-error mb-4" data-testid="sales-report-error">
            {errorMessage}
          </Text>
        )}

        {!accessDenied && (
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end mb-4">
            <div>
              <Label htmlFor="report-from">From Date</Label>
              <Input
                id="report-from"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                data-testid="report-from-input"
              />
            </div>
            <div>
              <Label htmlFor="report-to">To Date</Label>
              <Input
                id="report-to"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                data-testid="report-to-input"
              />
            </div>
            <div>
              <Label htmlFor="report-granularity">Granularity</Label>
              <select
                id="report-granularity"
                className="w-full h-8 rounded border px-2 text-sm bg-ui-bg-field"
                value={granularity}
                onChange={(e) => setGranularity(e.target.value as ReportGranularity)}
                data-testid="report-granularity-select"
              >
                <option value="day">Day</option>
                <option value="week">Week (ISO Mon)</option>
                <option value="month">Month</option>
              </select>
            </div>
            <div>
              <Label htmlFor="report-timezone">Timezone</Label>
              <Input
                id="report-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                data-testid="report-timezone-input"
              />
            </div>
            <div>
              <Label htmlFor="report-currency">Currency</Label>
              <select
                id="report-currency"
                className="w-full h-8 rounded border px-2 text-sm bg-ui-bg-field"
                value={currencyFilter}
                onChange={(e) => setCurrencyFilter(e.target.value as "" | ReportCurrency)}
                data-testid="report-currency-select"
              >
                <option value="">USD & EUR (Separated)</option>
                <option value="usd">USD Only</option>
                <option value="eur">EUR Only</option>
              </select>
            </div>
            {reportScope === "platform" && (
              <div>
                <Label htmlFor="report-merchant">Merchant ID</Label>
                <Input
                  id="report-merchant"
                  placeholder="merch_maikede_self"
                  value={merchantFilter}
                  onChange={(e) => setMerchantFilter(e.target.value)}
                  data-testid="report-merchant-input"
                />
              </div>
            )}
            <div>
              <Button
                size="small"
                onClick={handleApplyFilters}
                disabled={loading}
                data-testid="report-apply-btn"
              >
                Apply Filters
              </Button>
            </div>
          </div>
        )}
      </Container>

      {!accessDenied &&
        report &&
        visibleCurrencies.map((currency) => {
          const ledger = report.ledgers[currency]
          if (!ledger) return null
          return (
            <Container key={currency} data-testid={`ledger-card-${currency}`}>
              <div className="flex items-center justify-between mb-3">
                <Heading level="h2">{currency.toUpperCase()} Currency Ledger</Heading>
                <Badge color="grey" data-testid={`ledger-orders-${currency}`}>
                  Paid Orders: {ledger.order_count} | Canceled: {ledger.canceled_order_count}
                </Badge>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
                <div className="p-3 rounded border">
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Gross Captured
                  </Text>
                  <Text weight="plus" data-testid={`ledger-gross-${currency}`}>
                    {formatMinor(ledger.gross_captured_minor, currency)}
                  </Text>
                </div>
                <div className="p-3 rounded border">
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Settled Refunds
                  </Text>
                  <Text weight="plus" data-testid={`ledger-refunded-${currency}`}>
                    {formatMinor(ledger.refunded_minor, currency)}
                  </Text>
                </div>
                <div className="p-3 rounded border">
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Net Sales
                  </Text>
                  <Text weight="plus" data-testid={`ledger-net-${currency}`}>
                    {formatMinor(ledger.net_sales_minor, currency)}
                  </Text>
                </div>
                <div className="p-3 rounded border">
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Average Order Value
                  </Text>
                  <Text weight="plus" data-testid={`ledger-aov-${currency}`}>
                    {formatMinor(ledger.average_order_value_minor, currency)}
                  </Text>
                </div>
                <div className="p-3 rounded border">
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Refund Rate
                  </Text>
                  <Text weight="plus" data-testid={`ledger-rate-${currency}`}>
                    {formatBps(ledger.refund_rate_bps)}
                  </Text>
                </div>
              </div>

              {ledger.buckets.length > 0 && (
                <div className="mb-4">
                  <Heading level="h3" className="mb-2">
                    Time Buckets ({report.granularity}, {report.timezone})
                  </Heading>
                  <Table data-testid={`bucket-table-${currency}`}>
                    <Table.Header>
                      <Table.Row>
                        <Table.HeaderCell>Bucket</Table.HeaderCell>
                        <Table.HeaderCell>Orders</Table.HeaderCell>
                        <Table.HeaderCell>Gross</Table.HeaderCell>
                        <Table.HeaderCell>Refunded</Table.HeaderCell>
                        <Table.HeaderCell>Net</Table.HeaderCell>
                        <Table.HeaderCell>Refund Rate</Table.HeaderCell>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {ledger.buckets.map((bucket) => (
                        <Table.Row key={bucket.bucket_key}>
                          <Table.Cell>{bucket.bucket_key}</Table.Cell>
                          <Table.Cell>{bucket.order_count}</Table.Cell>
                          <Table.Cell>
                            {formatMinor(bucket.gross_captured_minor, currency)}
                          </Table.Cell>
                          <Table.Cell>{formatMinor(bucket.refunded_minor, currency)}</Table.Cell>
                          <Table.Cell>{formatMinor(bucket.net_sales_minor, currency)}</Table.Cell>
                          <Table.Cell>{formatBps(bucket.refund_rate_bps)}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table>
                </div>
              )}

              {ledger.reconciliation_orders.length > 0 && (
                <div>
                  <Heading level="h3" className="mb-2">
                    Order Reconciliation Breakdown
                  </Heading>
                  <Table data-testid={`reconciliation-table-${currency}`}>
                    <Table.Header>
                      <Table.Row>
                        <Table.HeaderCell>Order ID</Table.HeaderCell>
                        <Table.HeaderCell>Local Date</Table.HeaderCell>
                        <Table.HeaderCell>Merchant</Table.HeaderCell>
                        <Table.HeaderCell>Gross</Table.HeaderCell>
                        <Table.HeaderCell>Refunded</Table.HeaderCell>
                        <Table.HeaderCell>Net</Table.HeaderCell>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {ledger.reconciliation_orders.map((row) => (
                        <Table.Row key={row.order_id} data-testid={`recon-row-${row.order_id}`}>
                          <Table.Cell>{row.order_id}</Table.Cell>
                          <Table.Cell>{row.local_date}</Table.Cell>
                          <Table.Cell>{row.merchant_id}</Table.Cell>
                          <Table.Cell>{formatMinor(row.gross_captured_minor, currency)}</Table.Cell>
                          <Table.Cell>{formatMinor(row.refunded_minor, currency)}</Table.Cell>
                          <Table.Cell>{formatMinor(row.net_sales_minor, currency)}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table>
                </div>
              )}
            </Container>
          )
        })}
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Sales Reports",
})

export default SalesReportsPage
