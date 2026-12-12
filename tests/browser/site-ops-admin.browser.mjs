import assert from "node:assert/strict"
import { runIsolatedViteBrowser } from "./harness.mjs"

await runIsolatedViteBrowser({
  name: "site-ops-admin-browser",
  mountPath: "/__site-ops-admin",
  htmlTitle: "Isolated site placements",
  rootElementId: "site-ops-admin-root",
  entrySource: `import { createRoot } from 'react-dom/client'; import SiteOpsPage from '/src/admin/routes/site-ops/page.tsx'; createRoot(document.getElementById('site-ops-admin-root')).render(<SiteOpsPage />);`,
  initialReport: { network: { create: 0, toggle: 0, remove: 0 } },
  async execute({ page, origin, mountPath, report }) {
    let readRevoked = false
    let expireSessionOnToggle = false
    let holdList = false
    const releaseList = Promise.withResolvers()
    let placements = []
    let seq = 0

    await page.route("**/*", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort("blockedbyclient")
      if (!url.pathname.startsWith("/admin/")) return route.continue()
      const respond = (data, status = 200) =>
        route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) })

      if (url.pathname === "/admin/site-ops" && request.method() === "GET") {
        if (readRevoked) return respond({ message: "Denied" }, 403)
        const snapshot = { site_ops: [...placements], count: placements.length }
        if (holdList) {
          holdList = false
          await releaseList.promise
        }
        return respond(snapshot)
      }
      if (url.pathname === "/admin/site-ops" && request.method() === "POST") {
        report.network.create++
        const body = request.postDataJSON()
        const created = { id: `sops_01J${++seq}`, ...body }
        placements = [...placements, created]
        return respond({ site_op: created }, 201)
      }
      const match = /^\/admin\/site-ops\/(sops_[A-Za-z0-9]+)$/.exec(url.pathname)
      if (match && request.method() === "POST") {
        report.network.toggle++
        if (expireSessionOnToggle) return respond({ message: "Unauthorized" }, 401)
        const id = match[1]
        const patch = request.postDataJSON()
        let updated = null
        placements = placements.map((item) => {
          if (item.id !== id) return item
          updated = { ...item, ...patch }
          return updated
        })
        return respond({ site_op: updated })
      }
      if (match && request.method() === "DELETE") {
        report.network.remove++
        placements = placements.filter((item) => item.id !== match[1])
        return respond({ id: match[1], deleted: true })
      }
      return respond({ message: "Unexpected route" }, 404)
    })

    await page.goto(`${origin}${mountPath}`)
    await page.getByRole("heading", { name: "Site Placements", exact: true }).waitFor()

    await page.getByLabel("Title (EN)", { exact: true }).fill("Winter Rain Sale")
    await page.getByLabel("Link URL (/path or https://)", { exact: true }).fill("javascript:alert(1)")
    await page.getByRole("button", { name: "Create placement", exact: true }).click()
    await page.getByText("URLs must start with / or https://.").waitFor()
    assert.equal(report.network.create, 0)
    report.checks.push("unsafe javascript URLs are blocked before network dispatch")

    await page.getByLabel("Link URL (/path or https://)", { exact: true }).fill("/store")
    await page
      .getByRole("button", { name: "Create placement", exact: true })
      .evaluate((button) => {
        button.click()
        button.click()
      })
    await page.getByText("Winter Rain Sale").waitFor()
    assert.equal(report.network.create, 1)
    report.checks.push("double create click sends one placement creation request")

    await page.getByRole("button", { name: "Toggle placement sops_01J1" }).click()
    await page.getByText("Offline", { exact: true }).waitFor()
    assert.equal(report.network.toggle, 1)
    report.checks.push("manual offline toggle updates placement state")

    holdList = true
    try {
      const pendingGet = page.waitForRequest(
        (req) => req.method() === "GET" && new URL(req.url()).pathname === "/admin/site-ops"
      )
      await page.getByRole("button", { name: "Refresh list", exact: true }).click()
      await pendingGet
      readRevoked = true
      await page.getByRole("button", { name: "Refresh list", exact: true }).click()
      await page.getByRole("alert").waitFor()
      assert.equal(await page.getByText("Winter Rain Sale").count(), 0)
      releaseList.resolve()
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert.equal(await page.getByText("Winter Rain Sale").count(), 0)
      report.checks.push("revoked read access clears configured placements and ignores stale in-flight GET responses")
    } finally {
      releaseList.resolve()
    }

    readRevoked = false
    await page.getByRole("button", { name: "Refresh list", exact: true }).click()
    await page.getByText("Winter Rain Sale").waitFor()
    expireSessionOnToggle = true
    await page.getByRole("button", { name: "Toggle placement sops_01J1" }).click()
    await page.getByRole("alert").waitFor()
    assert.equal(await page.getByText("Winter Rain Sale").count(), 0)
    report.checks.push("401 session revocation on mutation clears stale placement rows immediately")
  },
})
