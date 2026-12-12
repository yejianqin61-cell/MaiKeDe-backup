import assert from "node:assert/strict"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { runIsolatedViteBrowser } from "./harness.mjs"

await runIsolatedViteBrowser({
  name: "refund-admin-browser",
  mountPath: "/__refund-browser",
  htmlTitle: "Isolated refund admin",
  rootElementId: "refund-browser",
  entrySource: `import { createRoot } from 'react-dom/client'; import RefundsPage from '/src/admin/routes/refunds/page.tsx'; createRoot(document.getElementById('refund-browser')).render(<RefundsPage />);`,
  initialReport: { network: { prepare: 0, execute: 0, reconcile: 0 } },
  async execute({ page, origin, mountPath, report, output }) {
    const preparedKeys = []
    const externalRefund = "fixture-gateway-refund"
    let intent
    let readRevoked = false
    let holdList = false
    let holdDetail = false
    const releaseList = Promise.withResolvers()
    const releaseDetail = Promise.withResolvers()

    await page.route("**/*", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort("blockedbyclient")
      if (!url.pathname.startsWith("/admin/")) return route.continue()
      const respond = (data, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) })
      const base = "/admin/refund-intents"
      const method = request.method()
      if (url.pathname === base && method === "GET") {
        if (readRevoked) return respond({ message: "Denied by isolated policy." }, 403)
        const snapshot = { intents: intent ? [intent] : [], count: intent ? 1 : 0 }
        if (holdList) {
          holdList = false
          await releaseList.promise
        }
        return respond(snapshot)
      }
      if (url.pathname === base && method === "POST") {
        report.network.prepare++
        const body = request.postDataJSON()
        preparedKeys.push(body.business_key)
        intent ??= {
          id: "rfi_browser_fixture",
          payment_id: body.payment_id,
          amount_minor: "500",
          currency_code: "usd",
          created_at: "2026-12-10T00:00:00Z",
          updated_at: "2026-12-10T00:00:00Z",
          status: "prepared",
          note: null,
          external_refund_id: null,
          dispatch_expires_at: null,
        }
        if (preparedKeys.length === 1) return route.abort("failed")
        return respond({ intent })
      }
      if (url.pathname === `${base}/${intent?.id}` && method === "GET") {
        if (readRevoked) return respond({ message: "Denied by isolated policy." }, 403)
        const snapshot = { intent }
        if (holdDetail) {
          holdDetail = false
          await releaseDetail.promise
        }
        return respond(snapshot)
      }
      if (url.pathname === `${base}/${intent?.id}/execute` && method === "POST") {
        report.network.execute++
        intent = { ...intent, status: "unknown" }
        return respond({ intent })
      }
      if (url.pathname === `${base}/${intent?.id}/reconcile` && method === "POST") {
        report.network.reconcile++
        if (request.postDataJSON().refund_id !== externalRefund) return respond({ message: "Evidence does not match." }, 409)
        intent = { ...intent, status: "succeeded", external_refund_id: externalRefund }
        return respond({ intent })
      }
      return respond({ message: "Unexpected isolated route." }, 404)
    })

    await page.goto(`${origin}${mountPath}`)
    await page.getByRole("heading", { name: "Refunds", exact: true }).waitFor()
    await page.getByLabel("Payment ID", { exact: true }).fill("pay_browser_fixture")
    await page.getByLabel("Amount in the payment currency").fill("5.00")
    const prepare = page.getByRole("button", { name: "Prepare refund", exact: true })
    await prepare.evaluate((button) => { button.click(); button.click() })
    await page.getByText("The outcome could not be confirmed.", { exact: false }).waitFor()
    assert.equal(report.network.prepare, 1)
    report.checks.push("double prepare makes one network request")

    await page.reload()
    assert.equal(await page.getByLabel("Payment ID", { exact: true }).inputValue(), "pay_browser_fixture")
    assert.equal(await page.getByLabel("Amount in the payment currency").inputValue(), "5.00")
    await prepare.click()
    await page.getByRole("button", { name: "Execute refund", exact: true }).waitFor()
    assert.equal(preparedKeys[0], preparedKeys[1])
    report.checks.push("reload after lost response reuses the original business key")

    await page.getByRole("button", { name: "Execute refund", exact: true }).click()
    await page.getByRole("button", { name: "Confirm and send refund", exact: true }).evaluate((button) => { button.click(); button.click() })
    await page.getByRole("button", { name: "Verify existing refund" }).waitFor()
    assert.equal(report.network.execute, 1)
    assert.equal(await page.getByRole("button", { name: /Execute refund|Confirm and send refund|Cancel reservation/ }).count(), 0)
    report.checks.push("unknown hides execute and cancel after one dispatch")

    await page.getByLabel("PayPal refund ID").fill("fixture-wrong-id")
    await page.getByRole("button", { name: "Verify existing refund" }).click()
    await page.getByText("The evidence did not match", { exact: false }).waitFor()
    await page.getByLabel("PayPal refund ID").fill(externalRefund)
    await page.getByRole("button", { name: "Verify existing refund" }).click()
    await page.getByText(`PayPal refund ID: ${externalRefund}`, { exact: true }).waitFor()
    assert.equal(report.network.execute, 1)
    assert.equal(report.network.reconcile, 2)
    assert.doesNotMatch(await page.locator("body").innerText(), /rf1\.|idempotency_key|attempt_id/)
    report.checks.push("invalid evidence stays reserved and valid evidence reconciles without redispatch")
    mkdirSync(output, { recursive: true })
    await page.screenshot({ path: path.join(output, "refund-admin-browser.png"), fullPage: true })

    const detailPath = `/admin/refund-intents/${intent.id}`
    const listPath = "/admin/refund-intents"
    const isGet = (request, pathname) => request.method() === "GET" && new URL(request.url()).pathname === pathname
    const currentRow = page.getByRole("button", { name: `View refund ${intent.id}` })
    const currentDetail = page.locator('[aria-label="Selected refund"]')
    await page.getByText("Loading refund intents…", { exact: true }).waitFor({ state: "hidden" })
    await currentRow.waitFor()
    holdDetail = true
    holdList = true
    try {
      await Promise.all([
        page.waitForRequest((request) => isGet(request, detailPath)),
        page.getByRole("button", { name: "Refresh selected status" }).click(),
      ])
      await Promise.all([
        page.waitForRequest((request) => isGet(request, listPath)),
        page.getByRole("button", { name: "Refresh list" }).click(),
      ])
      readRevoked = true
      await page.getByLabel("Filter by payment ID").fill("pay_browser_fixture")
      await Promise.all([
        page.waitForResponse((response) => isGet(response.request(), listPath) && response.status() === 403),
        page.getByRole("button", { name: "Filter", exact: true }).click(),
      ])
      await page.getByRole("alert").waitFor()
      assert.equal(await currentRow.count(), 0)
      assert.equal(await currentDetail.count(), 0)
      assert.match(await page.getByRole("alert").innerText(), /do not allow reading refunds/i)
      const detailDelivered = page.waitForResponse((response) => isGet(response.request(), detailPath) && response.status() === 200)
      const listDelivered = page.waitForResponse((response) => isGet(response.request(), listPath) && response.status() === 200)
      releaseList.resolve()
      releaseDetail.resolve()
      const responses = await Promise.all([detailDelivered, listDelivered])
      await Promise.all(responses.map((response) => response.finished()))
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert.equal(await currentRow.count(), 0)
      assert.equal(await currentDetail.count(), 0)
      report.checks.push("revoked read access clears records and ignores earlier authorized responses")
    } finally {
      releaseList.resolve()
      releaseDetail.resolve()
    }
  },
})
