import assert from "node:assert/strict"
import { runIsolatedViteBrowser } from "./harness.mjs"

const settledIntent = `rfi_${"b".repeat(40)}`

await runIsolatedViteBrowser({
  name: "after-sales-admin-browser",
  mountPath: "/__after-sales-admin",
  htmlTitle: "Isolated after-sales admin",
  rootElementId: "after-sales-admin-root",
  entrySource: `import { createRoot } from 'react-dom/client'; import AfterSalesPage from '/src/admin/routes/after-sales/page.tsx'; createRoot(document.getElementById('after-sales-admin-root')).render(<AfterSalesPage />);`,
  initialReport: { network: { approve: 0, restock: 0, complete: 0 } },
  async execute({ page, origin, mountPath, report }) {
    let readRevoked = false
    let expireOnTransition = false
    let holdList = false
    const releaseList = Promise.withResolvers()
    let caseItem = {
      id: "asr_01JRETURN1",
      order_id: "order_01JORDER1",
      customer_id: "cus_01JBUYER",
      kind: "return_refund",
      reason_code: "damaged",
      reason_note: "Rib bent during transit",
      requested_amount_minor: "1500",
      currency_code: "usd",
      status: "requested",
      restocked_at: null,
      refund_intent_id: null,
      replacement_order_id: null,
      operator_note: null,
      created_at: "2026-12-12T04:00:00Z",
    }

    await page.route("**/*", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort("blockedbyclient")
      if (!url.pathname.startsWith("/admin/")) return route.continue()
      const respond = (data, status = 200) =>
        route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) })

      if (url.pathname === "/admin/after-sales" && request.method() === "GET") {
        if (readRevoked) return respond({ message: "Denied" }, 403)
        const snapshot = { after_sales: [{ ...caseItem }], count: 1 }
        if (holdList) {
          holdList = false
          await releaseList.promise
        }
        return respond(snapshot)
      }

      if (
        url.pathname === `/admin/after-sales/${caseItem.id}/transition` &&
        request.method() === "POST"
      ) {
        if (expireOnTransition) return respond({ message: "Unauthorized" }, 401)
        const body = request.postDataJSON()
        if (body.action === "approve") {
          report.network.approve++
          caseItem = { ...caseItem, status: "approved", operator_note: body.operator_note }
          return respond({ after_sales_request: caseItem })
        }
        if (body.action === "receive_and_restock") {
          report.network.restock++
          caseItem = {
            ...caseItem,
            status: "received_restocked",
            restocked_at: "2026-12-12T05:00:00Z",
          }
          return respond({ after_sales_request: caseItem })
        }
        if (body.action === "complete") {
          report.network.complete++
          if (body.refund_intent_id !== settledIntent) {
            return respond({ message: "Refund intent mismatch" }, 409)
          }
          caseItem = {
            ...caseItem,
            status: "completed",
            refund_intent_id: body.refund_intent_id,
          }
          return respond({ after_sales_request: caseItem })
        }
      }
      return respond({ message: "Unexpected route" }, 404)
    })

    await page.goto(`${origin}${mountPath}`)
    await page.getByRole("heading", { name: "After-Sales & Returns", exact: true }).waitFor()
    await page.getByText("USD 15.00").waitFor()

    await page.getByRole("button", { name: "Inspect case asr_01JRETURN1" }).click()
    await page
      .getByRole("button", { name: "Approve request", exact: true })
      .evaluate((btn) => {
        btn.click()
        btn.click()
      })
    await page.getByRole("button", { name: "Confirm return & restock", exact: true }).waitFor()
    assert.equal(report.network.approve, 1)
    report.checks.push("double approve click sends one approval request")

    await page
      .getByRole("button", { name: "Confirm return & restock", exact: true })
      .evaluate((btn) => {
        btn.click()
        btn.click()
      })
    await page.getByRole("button", { name: "Complete case", exact: true }).waitFor()
    assert.equal(report.network.restock, 1)
    report.checks.push("warehouse receipt and inventory restock executes once")

    await page.getByLabel("Settled Refund Intent ID (rfi_...)", { exact: true }).fill(settledIntent)
    await page.getByRole("button", { name: "Complete case", exact: true }).click()
    await page.getByText("Completed", { exact: true }).waitFor()
    assert.equal(report.network.complete, 1)
    report.checks.push("completion links settled refund intent")

    holdList = true
    try {
      const pendingGet = page.waitForRequest(
        (req) => req.method() === "GET" && new URL(req.url()).pathname === "/admin/after-sales"
      )
      await page.getByRole("button", { name: "Refresh cases", exact: true }).click()
      await pendingGet
      readRevoked = true
      await page.getByRole("button", { name: "Refresh cases", exact: true }).click()
      await page.getByRole("alert").waitFor()
      assert.equal(await page.getByText("order_01JORDER1").count(), 0)
      releaseList.resolve()
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert.equal(await page.getByText("order_01JORDER1").count(), 0)
      report.checks.push("revoked read access clears after-sales case records and ignores stale in-flight GET responses")
    } finally {
      releaseList.resolve()
    }

    caseItem = { ...caseItem, status: "requested" }
    readRevoked = false
    await page.getByRole("button", { name: "Refresh cases", exact: true }).click()
    await page.getByText("order_01JORDER1").waitFor()
    await page.getByRole("button", { name: "Inspect case asr_01JRETURN1" }).click()
    expireOnTransition = true
    await page.getByRole("button", { name: "Approve request", exact: true }).click()
    await page.getByRole("alert").waitFor()
    assert.equal(await page.getByText("order_01JORDER1").count(), 0)
    assert.equal(await page.locator('[aria-label="Selected after-sales case"]').count(), 0)
    report.checks.push("401 session revocation on transition clears table and selected detail immediately")
  },
})
