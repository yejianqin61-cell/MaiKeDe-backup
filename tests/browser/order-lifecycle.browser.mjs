import assert from "node:assert/strict"
import { runIsolatedViteBrowser } from "./harness.mjs"

await runIsolatedViteBrowser({
  name: "order-lifecycle-browser",
  appSubdir: "maikede-storefront",
  mountPath: "/__order-lifecycle",
  htmlTitle: "Isolated storefront order lifecycle",
  rootElementId: "order-lifecycle-root",
  entrySource: `
    import { useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import OrderLifecyclePanel from '/src/modules/order/components/order-lifecycle-panel/index.tsx';
    function Wrapper() {
      const [locale, setLocale] = useState('en');
      return (
        <div>
          <button type="button" onClick={() => setLocale(locale === 'en' ? 'zh' : 'en')}>
            Toggle locale
          </button>
          <OrderLifecyclePanel
            order={{
              id: 'order_01JCUST1',
              currency_code: 'usd',
              items: [{ id: 'item_01JUMB', title: 'Storm Umbrella', quantity: 2 }],
            }}
            locale={locale}
            apiBaseUrl=""
            publishableKey="pk_isolated_fixture"
          />
        </div>
      );
    }
    createRoot(document.getElementById('order-lifecycle-root')).render(<Wrapper />);
  `,
  initialReport: { network: { confirmDelivery: 0, submitAfterSales: 0 } },
  async execute({ page, origin, mountPath, report }) {
    const submittedKeys = []
    let sessionRevoked = false
    let tracking = {
      order_id: "order_01JCUST1",
      lifecycle_stage: "shipped",
      can_confirm_delivery: true,
      customer_receipt_at: null,
      packages: [
        {
          fulfillment_id: "ful_1",
          carrier: "DHL Express",
          tracking_number: "DHL9988776655",
          tracking_url: "https://www.dhl.com/en/express/tracking.html?AWB=DHL9988776655",
          shipped_at: "2026-12-12T01:00:00Z",
          delivered_at: null,
        },
      ],
      milestones: [
        { key: "placed", reached: true, at: "2026-12-12T00:00:00Z" },
        { key: "paid", reached: true, at: "2026-12-12T00:05:00Z" },
        { key: "shipped", reached: true, at: "2026-12-12T01:00:00Z" },
        { key: "delivered", reached: false, at: null },
        { key: "completed", reached: false, at: null },
      ],
    }
    let cases = [
      {
        id: "asr_01JEXCH",
        order_id: "order_01JCUST1",
        kind: "exchange_rebook",
        reason_code: "size_mismatch",
        reason_note: null,
        requested_amount_minor: "0",
        currency_code: "usd",
        status: "completed",
        restocked_at: "2026-12-12T02:00:00Z",
        replacement_order_id: "order_01JREPL99",
      },
    ]

    await page.route("**/*", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort("blockedbyclient")
      const respond = (data, status = 200) =>
        route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) })

      if (url.pathname === "/store/orders/order_01JCUST1/tracking" && request.method() === "GET") {
        if (sessionRevoked) return respond({ message: "Unauthorized" }, 401)
        return respond({ tracking })
      }
      if (
        url.pathname === "/store/orders/order_01JCUST1/confirm-delivery" &&
        request.method() === "POST"
      ) {
        report.network.confirmDelivery++
        tracking = {
          ...tracking,
          lifecycle_stage: "completed",
          can_confirm_delivery: false,
          customer_receipt_at: "2026-12-12T06:00:00Z",
        }
        return respond({ tracking })
      }
      if (
        url.pathname === "/store/orders/order_01JCUST1/after-sales" &&
        request.method() === "GET"
      ) {
        if (sessionRevoked) return respond({ message: "Unauthorized" }, 401)
        return respond({ after_sales: cases, count: cases.length })
      }
      if (
        url.pathname === "/store/orders/order_01JCUST1/after-sales" &&
        request.method() === "POST"
      ) {
        report.network.submitAfterSales++
        const body = request.postDataJSON()
        submittedKeys.push(body.business_key)
        if (submittedKeys.length === 1) {
          return route.abort("failed")
        }
        const created = {
          id: "asr_01JNEWRET",
          order_id: "order_01JCUST1",
          kind: body.kind,
          reason_code: body.reason_code,
          reason_note: body.reason_note,
          requested_amount_minor: body.requested_amount_minor,
          currency_code: "usd",
          status: "requested",
          restocked_at: null,
          replacement_order_id: null,
        }
        cases = [created, ...cases]
        return respond({ after_sales_request: created }, 201)
      }
      return route.continue()
    })

    await page.goto(`${origin}${mountPath}`)
    await page.getByTestId("tracking-link-DHL9988776655").waitFor()
    await page.getByTestId("replacement-link-asr_01JEXCH").waitFor()
    assert.match(await page.getByTestId("replacement-link-asr_01JEXCH").innerText(), /order_01JREPL99/)
    report.checks.push("renders carrier tracking link and linked exchange replacement order")

    await page.getByTestId("confirm-delivery-btn").evaluate((btn) => {
      btn.click()
      btn.click()
    })
    await page.getByTestId("delivery-alert").waitFor()
    assert.equal(report.network.confirmDelivery, 1)
    assert.match(await page.getByTestId("tracking-stage").innerText(), /completed/)
    report.checks.push("double confirm-delivery click sends one completion request")

    await page.getByRole("button", { name: "Toggle locale", exact: true }).click()
    await page.getByRole("heading", { name: "物流轨迹与签收确认", exact: true }).waitFor()

    await page.getByTestId("as-qty").fill("0x1")
    await page.getByTestId("as-amount").fill("15.00")
    await page.getByTestId("as-submit").click()
    await page.getByTestId("as-error").waitFor()
    assert.equal(report.network.submitAfterSales, 0)
    await page.getByTestId("as-qty").fill("1")

    await page.getByTestId("as-submit").click()
    await page.getByTestId("as-error").waitFor()

    await page.getByTestId("as-submit").click()
    await page.getByTestId("as-success").waitFor()
    assert.equal(report.network.submitAfterSales, 2)
    assert.equal(submittedKeys[0], submittedKeys[1])
    await page.getByTestId("after-sales-card-asr_01JNEWRET").waitFor()
    report.checks.push("network failure retry reuses idempotent business_key and records return request")

    sessionRevoked = true
    await page.getByTestId("as-amount").fill("5.00")
    await page.getByTestId("as-submit").click()
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="tracking-link-DHL9988776655"]').length === 0
    )
    assert.equal(await page.getByTestId("after-sales-card-asr_01JNEWRET").count(), 0)
    report.checks.push("401 revocation on refresh clears previously rendered tracking and after-sales state")
  },
})
