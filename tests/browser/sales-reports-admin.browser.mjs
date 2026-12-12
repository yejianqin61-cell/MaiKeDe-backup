import assert from "node:assert/strict"
import { runIsolatedViteBrowser } from "./harness.mjs"

await runIsolatedViteBrowser({
  name: "sales-reports-admin-browser",
  mountPath: "/__sales-reports-admin",
  htmlTitle: "Isolated sales reports admin",
  rootElementId: "sales-reports-admin-root",
  entrySource: `import { createRoot } from 'react-dom/client'; import SalesReportsPage from '/src/admin/routes/sales-reports/page.tsx'; createRoot(document.getElementById('sales-reports-admin-root')).render(<SalesReportsPage />);`,
  initialReport: { network: { reportFetches: 0 } },
  async execute({ page, origin, mountPath, report }) {
    let revoked = false
    let holdNextReport = false
    const releaseReport = Promise.withResolvers()

    await page.route("**/*", async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin !== origin) {
        await route.abort()
        return
      }
      if (url.pathname === "/admin/reports/sales" && req.method() === "GET") {
        report.network.reportFetches += 1
        if (holdNextReport) {
          holdNextReport = false
          await releaseReport.promise
        }
        if (revoked) {
          await route.fulfill({
            status: 403,
            contentType: "application/json",
            body: JSON.stringify({ message: "Sales report read permission is required" }),
          })
          return
        }
        const currencyFilter = url.searchParams.get("currency_code") || null
        const usdLedger = {
          currency_code: "usd",
          order_count: 2,
          canceled_order_count: 1,
          unpaid_order_count: 0,
          gross_captured_minor: "19999",
          refunded_minor: "3050",
          net_sales_minor: "16949",
          over_refunded_minor: "0",
          average_order_value_minor: "10000",
          refund_rate_bps: 1525,
          buckets: [
            {
              bucket_key: "2026-12-01",
              order_count: 1,
              gross_captured_minor: "12050",
              refunded_minor: "2050",
              net_sales_minor: "10000",
              average_order_value_minor: "12050",
              refund_rate_bps: 1701,
            },
            {
              bucket_key: "2026-12-03",
              order_count: 1,
              gross_captured_minor: "7949",
              refunded_minor: "1000",
              net_sales_minor: "6949",
              average_order_value_minor: "7949",
              refund_rate_bps: 1258,
            },
          ],
          reconciliation_orders: [
            {
              order_id: "order_usd_2",
              created_at: "2026-12-03T15:00:00.000Z",
              local_date: "2026-12-03",
              bucket_key: "2026-12-03",
              currency_code: "usd",
              merchant_id: "merch_maikede_self",
              is_single_merchant: true,
              gross_captured_minor: "7949",
              refunded_minor: "1000",
              net_sales_minor: "6949",
            },
            {
              order_id: "order_usd_1",
              created_at: "2026-12-01T22:30:00.000Z",
              local_date: "2026-12-01",
              bucket_key: "2026-12-01",
              currency_code: "usd",
              merchant_id: "merch_maikede_self",
              is_single_merchant: true,
              gross_captured_minor: "12050",
              refunded_minor: "2050",
              net_sales_minor: "10000",
            },
          ],
        }
        const eurLedger = {
          currency_code: "eur",
          order_count: 1,
          canceled_order_count: 0,
          unpaid_order_count: 0,
          gross_captured_minor: "8800",
          refunded_minor: "2200",
          net_sales_minor: "6600",
          over_refunded_minor: "0",
          average_order_value_minor: "8800",
          refund_rate_bps: 2500,
          buckets: [
            {
              bucket_key: "2026-12-05",
              order_count: 1,
              gross_captured_minor: "8800",
              refunded_minor: "2200",
              net_sales_minor: "6600",
              average_order_value_minor: "8800",
              refund_rate_bps: 2500,
            },
          ],
          reconciliation_orders: [
            {
              order_id: "order_eur_1",
              created_at: "2026-12-05T12:00:00.000Z",
              local_date: "2026-12-05",
              bucket_key: "2026-12-05",
              currency_code: "eur",
              merchant_id: "merch_maikede_self",
              is_single_merchant: true,
              gross_captured_minor: "8800",
              refunded_minor: "2200",
              net_sales_minor: "6600",
            },
          ],
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            report_scope: "merchant",
            report: {
              attribution: "order_cohort",
              granularity: url.searchParams.get("granularity") || "day",
              timezone: url.searchParams.get("timezone") || "UTC",
              filters: {
                from: url.searchParams.get("from"),
                to: url.searchParams.get("to"),
                currency_code: currencyFilter,
                merchant_id: "merch_maikede_self",
                site: null,
              },
              ledgers: { usd: usdLedger, eur: eurLedger },
              active_currencies: ["usd", "eur"],
              anomalies: [],
            },
          }),
        })
        return
      }
      await route.continue()
    })

    await page.goto(`${origin}${mountPath}`, { waitUntil: "networkidle" })

    await page.getByTestId("ledger-gross-usd").waitFor({ state: "visible" })
    assert.equal(await page.getByTestId("ledger-gross-usd").textContent(), "USD 199.99")
    assert.equal(await page.getByTestId("ledger-refunded-usd").textContent(), "USD 30.50")
    assert.equal(await page.getByTestId("ledger-net-usd").textContent(), "USD 169.49")
    assert.equal(await page.getByTestId("ledger-aov-usd").textContent(), "USD 100.00")
    assert.equal(await page.getByTestId("ledger-rate-usd").textContent(), "15.25%")
    assert.equal(await page.getByTestId("ledger-gross-eur").textContent(), "EUR 88.00")
    assert.equal(await page.getByTestId("ledger-net-eur").textContent(), "EUR 66.00")
    assert.equal(await page.getByTestId("report-merchant-input").count(), 0)
    report.checks.push(
      "renders separated USD and EUR sample ledgers with exact minor-unit reconciliation and hides cross-merchant input in merchant scope"
    )

    await page.getByTestId("report-currency-select").selectOption("usd")
    const beforeApply = report.network.reportFetches
    await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="report-apply-btn"]')
      btn.click()
      btn.click()
    })
    await page.waitForTimeout(80)
    assert.equal(report.network.reportFetches, beforeApply + 1)
    assert.equal(await page.getByTestId("ledger-card-eur").count(), 0)
    report.checks.push("double Apply Filters click dispatches one report query and narrows visible currency ledger")

    holdNextReport = true
    const slowRefresh = page.getByTestId("sales-report-refresh-btn").click()
    await page.waitForTimeout(40)
    revoked = true
    await page.getByTestId("sales-report-refresh-btn").click()
    await page.getByTestId("sales-report-error").waitFor({ state: "visible" })
    releaseReport.resolve()
    await slowRefresh
    await page.waitForTimeout(40)

    assert.equal(await page.getByTestId("ledger-card-usd").count(), 0)
    assert.equal(await page.getByTestId("ledger-card-eur").count(), 0)
    assert.equal(await page.getByTestId("report-apply-btn").count(), 0)
    assert.equal(await page.getByTestId("sales-report-scope-badge").count(), 0)
    report.checks.push("revoked report access clears financial figures and ignores earlier in-flight responses")
  },
})
