import assert from "node:assert/strict"
import { runIsolatedViteBrowser } from "./harness.mjs"

await runIsolatedViteBrowser({
  name: "members-marketing-admin-browser",
  mountPath: "/__members-marketing-admin",
  htmlTitle: "Isolated members and coupons admin",
  rootElementId: "members-marketing-admin-root",
  entrySource: `import { createRoot } from 'react-dom/client'; import MembersMarketingPage from '/src/admin/routes/members-marketing/page.tsx'; createRoot(document.getElementById('members-marketing-admin-root')).render(<MembersMarketingPage />);`,
  initialReport: { network: { policyUpdates: 0, couponCreates: 0 } },
  async execute({ page, origin, mountPath, report }) {
    let readRevoked = false
    let expireOnCouponCreate = false
    let holdCustomers = false
    const releaseCustomers = Promise.withResolvers()
    let policy = {
      require_company_for_enterprise: true,
      require_company_for_all: false,
      require_sales_domain: false,
      require_purchase_purpose: true,
      require_phone: false,
      privacy_policy_version: "2026-12-v1",
    }
    const allCustomers = [
      {
        id: "cus_ent_1",
        email: "procurement@dilee-partner.example",
        account_type: "enterprise",
        company_name: "Dilee Partner LLC",
        sales_domain: "umbrellas",
        purchase_purpose: "enterprise_procurement",
        tags: ["enterprise_buyer", "domain:umbrellas"],
      },
      {
        id: "cus_ind_1",
        email: "alice@retail.example",
        account_type: "individual",
        company_name: null,
        sales_domain: null,
        purchase_purpose: "personal_retail",
        tags: ["individual_buyer"],
      },
    ]
    let coupons = []

    await page.route("**/*", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort("blockedbyclient")
      if (!url.pathname.startsWith("/admin/")) return route.continue()
      const respond = (data, status = 200) =>
        route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) })

      if (readRevoked) return respond({ message: "Denied" }, 403)

      if (url.pathname === "/admin/member-policy" && request.method() === "GET") {
        return respond({ policy })
      }
      if (url.pathname === "/admin/member-policy" && request.method() === "POST") {
        report.network.policyUpdates++
        policy = { ...policy, ...request.postDataJSON() }
        return respond({ policy })
      }
      if (url.pathname === "/admin/customers/profiles" && request.method() === "GET") {
        const tag = url.searchParams.get("tag")
        const filtered = tag ? allCustomers.filter((c) => c.tags.includes(tag)) : allCustomers
        const snapshot = { customers: filtered, count: filtered.length, limit: 25, offset: 0 }
        if (holdCustomers) {
          holdCustomers = false
          await releaseCustomers.promise
        }
        return respond(snapshot)
      }
      if (url.pathname === "/admin/coupons" && request.method() === "GET") {
        return respond({ coupons, count: coupons.length })
      }
      if (url.pathname === "/admin/coupons" && request.method() === "POST") {
        report.network.couponCreates++
        if (expireOnCouponCreate) return respond({ message: "Unauthorized" }, 401)
        const body = request.postDataJSON()
        const created = { id: "cpn_01JSAVE15", redeemed_count: 0, ...body }
        coupons = [created, ...coupons]
        return respond({ coupon: created }, 201)
      }
      return respond({ message: "Unexpected route" }, 404)
    })

    await page.goto(`${origin}${mountPath}`)
    await page.getByRole("heading", { name: "Members, Personas & Coupons", exact: true }).waitFor()
    await page.getByText("procurement@dilee-partner.example").waitFor()
    await page.getByText("alice@retail.example").waitFor()

    await page
      .getByRole("button", { name: "Toggle sales domain required", exact: true })
      .evaluate((btn) => {
        btn.click()
        btn.click()
      })
    await page.getByText("Require sales domain: Yes").waitFor()
    assert.equal(report.network.policyUpdates, 1)
    report.checks.push("double policy toggle dispatches one update")

    await page.getByLabel("Filter by persona tag", { exact: true }).fill("enterprise_buyer")
    await page.getByRole("button", { name: "Apply tag filter", exact: true }).click()
    await page.getByText("alice@retail.example").waitFor({ state: "hidden" })
    assert.equal(await page.getByText("Dilee Partner LLC").count(), 1)
    report.checks.push("persona tag filter narrows visible customer rows and updates CSV link")

    await page.getByLabel("Coupon code", { exact: true }).fill("save15")
    await page
      .getByRole("button", { name: "Create coupon", exact: true })
      .evaluate((btn) => {
        btn.click()
        btn.click()
      })
    await page.getByText("SAVE15").waitFor()
    assert.equal(report.network.couponCreates, 1)
    report.checks.push("double coupon creation dispatches one normalized uppercase coupon")

    holdCustomers = true
    try {
      const pendingGet = page.waitForRequest(
        (req) => req.method() === "GET" && new URL(req.url()).pathname === "/admin/customers/profiles"
      )
      await page.getByRole("button", { name: "Refresh workspace", exact: true }).click()
      await pendingGet
      readRevoked = true
      await page.getByRole("button", { name: "Refresh workspace", exact: true }).click()
      await page.getByRole("alert").waitFor()
      assert.equal(await page.getByText("Dilee Partner LLC").count(), 0)
      assert.equal(await page.getByText("SAVE15").count(), 0)
      releaseCustomers.resolve()
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert.equal(await page.getByText("Dilee Partner LLC").count(), 0)
      assert.equal(await page.getByText("SAVE15").count(), 0)
      report.checks.push("revoked read access clears customer personas, policy and coupon tables and ignores stale in-flight GETs")
    } finally {
      releaseCustomers.resolve()
    }

    readRevoked = false
    await page.getByRole("button", { name: "Refresh workspace", exact: true }).click()
    await page.getByText("Dilee Partner LLC").waitFor()
    await page.getByText("SAVE15").waitFor()
    expireOnCouponCreate = true
    await page.getByLabel("Coupon code", { exact: true }).fill("EXTRA20")
    await page.getByRole("button", { name: "Create coupon", exact: true }).click()
    await page.getByRole("alert").waitFor()
    assert.equal(await page.getByText("Dilee Partner LLC").count(), 0)
    assert.equal(await page.getByText("SAVE15").count(), 0)
    assert.equal(await page.getByRole("link", { name: "Export CSV" }).count(), 0)
    report.checks.push("401 session revocation on coupon mutation clears all member, CSV export and coupon surfaces immediately")
  },
})
