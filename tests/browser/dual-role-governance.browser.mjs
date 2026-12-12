import assert from "node:assert/strict"
import { runIsolatedViteBrowser } from "./harness.mjs"

await runIsolatedViteBrowser({
  name: "dual-role-governance-browser",
  mountPath: "/__dual-role-governance",
  htmlTitle: "Isolated dual-role merchant and platform governance",
  rootElementId: "dual-role-governance-root",
  entrySource: `import { createRoot } from 'react-dom/client'; import OperationsGovernancePage from '/src/admin/routes/platform-governance/page.tsx'; createRoot(document.getElementById('dual-role-governance-root')).render(<OperationsGovernancePage />);`,
  initialReport: {
    network: {
      submitAuditPosts: 0,
      platformDecisionPosts: 0,
      unauthorizedPlatformAttempts: 0,
    },
  },
  async execute({ page, origin, mountPath, report }) {
    let activeRole = "merchant"
    let productAuditStatus = "unsubmitted"
    let productStatus = "draft"
    let holdNextAuditsGet = false
    const releaseAuditsGet = Promise.withResolvers()

    await page.route("**/*", async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin !== origin) {
        await route.abort()
        return
      }

      if (url.pathname === "/admin/operator-session/capabilities" && req.method() === "GET") {
        if (activeRole === "revoked") {
          await route.fulfill({
            status: 401,
            contentType: "application/json",
            body: JSON.stringify({ message: "Unauthorized" }),
          })
          return
        }
        const isPlatform = activeRole === "platform"
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            capabilities: {
              actor_id: isPlatform ? "usr_plat_1" : "usr_merch_1",
              roles: isPlatform ? ["platform_admin"] : ["merchant_operator"],
              report_scope: isPlatform ? "platform" : "merchant",
              allowed_merchant_ids: isPlatform ? ["*"] : ["merch_maikede_self"],
              surfaces: {
                merchant_workspace: { read: !isPlatform, write: !isPlatform },
                inquiries: { read: !isPlatform, write: !isPlatform },
                product_questions: { read: !isPlatform, write: !isPlatform },
                refunds_after_sales: { read: !isPlatform, write: !isPlatform },
                sales_reports: { read: true },
                platform_product_audits: { read: isPlatform, write: isPlatform },
                site_ops: { read: isPlatform, write: isPlatform },
                members_marketing: { read: isPlatform, write: isPlatform, export: isPlatform },
              },
              navigation: {
                show_merchant_workspace: !isPlatform,
                show_sales_reports: true,
                show_platform_governance: isPlatform,
                show_site_ops: isPlatform,
                show_members_marketing: isPlatform,
              },
            },
          }),
        })
        return
      }

      if (url.pathname === "/admin/merchant-workspace/overview" && req.method() === "GET") {
        if (activeRole !== "merchant") {
          await route.fulfill({
            status: 403,
            contentType: "application/json",
            body: JSON.stringify({ message: "Merchant workspace read permission is required" }),
          })
          return
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            merchant: {
              merchant_id: "merch_maikede_self",
              merchant_code: "maikede-self",
              display_name: "MaikeDe Self-Operated International",
            },
            low_stock_threshold: 10,
            catalog: {
              published_count: productStatus === "published" ? 1 : 0,
              draft_count: productStatus === "published" ? 0 : 1,
              pending_audit_count: productAuditStatus === "pending" ? 1 : 0,
              rejected_audit_count: 0,
              certification_blocked_count: 1,
              products: [
                {
                  id: "prod_umb_01",
                  handle: "uv-compact-umbrella",
                  title: "UV Compact Umbrella",
                  status: productStatus,
                  audit_status: productAuditStatus,
                  certification_ok: true,
                  certification_missing_fields: [],
                },
                {
                  id: "prod_nocert_02",
                  handle: "unverified-raincoat",
                  title: "Unverified Raincoat",
                  status: "draft",
                  audit_status: "unsubmitted",
                  certification_ok: false,
                  certification_missing_fields: ["certification_type", "certification_number"],
                },
              ],
            },
            queues: {
              pending_inquiries_count: 3,
              pending_questions_count: 1,
              open_after_sales_count: 2,
              awaiting_fulfillment_orders_count: 4,
            },
            low_stock_alerts: [
              {
                inventory_item_id: "iitem_umb_01",
                sku: "UMB-UV-BLK",
                title: "UV Compact Umbrella Black",
                location_id: "sloc_us_east",
                stocked_quantity: 9,
                reserved_quantity: 6,
                available_quantity: 3,
              },
            ],
          }),
        })
        return
      }

      if (
        url.pathname === "/admin/merchant-workspace/products/prod_umb_01/submit-audit" &&
        req.method() === "POST"
      ) {
        if (activeRole !== "merchant") {
          await route.fulfill({ status: 403, body: JSON.stringify({ message: "Forbidden" }) })
          return
        }
        report.network.submitAuditPosts += 1
        productAuditStatus = "pending"
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            product_id: "prod_umb_01",
            audit_status: "pending",
            already_pending: false,
          }),
        })
        return
      }

      if (
        (url.pathname === "/admin/platform/product-audits" ||
          url.pathname === "/admin/customers/profiles/export") &&
        req.method() === "GET"
      ) {
        if (holdNextAuditsGet && url.pathname === "/admin/platform/product-audits") {
          holdNextAuditsGet = false
          await releaseAuditsGet.promise
        }
        if (activeRole !== "platform") {
          report.network.unauthorizedPlatformAttempts += 1
          await route.fulfill({
            status: 403,
            contentType: "application/json",
            body: JSON.stringify({ message: "Platform governance permission is required" }),
          })
          return
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            audits: [
              {
                product_id: "prod_umb_01",
                handle: "uv-compact-umbrella",
                title: "UV Compact Umbrella",
                status: productStatus,
                merchant_id: "merch_maikede_self",
                merchant_code: "maikede-self",
                audit_status: productAuditStatus,
                audited_by: null,
                audited_at: null,
                audit_note: null,
                submitted_at: "2026-12-12T09:00:00.000Z",
                certification_ok: true,
                certification_missing_fields: [],
                certification_message: "",
              },
            ],
            count: 1,
          }),
        })
        return
      }

      if (
        url.pathname === "/admin/platform/product-audits/prod_umb_01" &&
        req.method() === "POST"
      ) {
        if (holdNextAuditsGet && url.pathname === "/admin/platform/product-audits") {
          holdNextAuditsGet = false
          await releaseAuditsGet.promise
        }
        if (activeRole !== "platform") {
          await route.fulfill({ status: 403, body: JSON.stringify({ message: "Forbidden" }) })
          return
        }
        report.network.platformDecisionPosts += 1
        const payload = JSON.parse(req.postData() || "{}")
        if (payload.action === "approve") {
          productAuditStatus = "approved"
          if (payload.publish) productStatus = "published"
        } else {
          productAuditStatus = "rejected"
          productStatus = "draft"
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            audit: {
              product_id: "prod_umb_01",
              audit_status: productAuditStatus,
              status: productStatus,
            },
          }),
        })
        return
      }

      await route.continue()
    })

    await page.goto(`${origin}${mountPath}`, { waitUntil: "networkidle" })

    await page.getByTestId("merchant-workbench-panel").waitFor({ state: "visible" })
    assert.equal(await page.getByTestId("platform-governance-panel").count(), 0)
    assert.equal(await page.getByTestId("platform-link-site-ops").count(), 0)
    assert.equal(await page.getByTestId("platform-link-members").count(), 0)
    assert.equal(await page.getByTestId("queue-awaiting-fulfillment").textContent(), "4")
    assert.equal(await page.getByTestId("low-stock-row-UMB-UV-BLK").isVisible(), true)
    assert.equal(
      await page.getByTestId("submit-audit-btn-prod_nocert_02").isDisabled(),
      true
    )

    const directStatuses = await page.evaluate(async () => {
      const [auditsRes, exportRes] = await Promise.all([
        fetch("/admin/platform/product-audits"),
        fetch("/admin/customers/profiles/export"),
      ])
      return [auditsRes.status, exportRes.status]
    })
    assert.deepEqual(directStatuses, [403, 403])
    report.checks.push(
      "merchant role sees self-operated workbench and low-stock alerts, hides platform governance panels, and receives 403 on direct platform API calls"
    )

    await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="submit-audit-btn-prod_umb_01"]')
      btn.click()
      btn.click()
    })
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="merchant-audit-status-prod_umb_01"]')
          ?.textContent === "pending"
    )
    assert.equal(report.network.submitAuditPosts, 1)
    report.checks.push("double Submit for Audit click dispatches one merchant audit submission")

    activeRole = "platform"
    await page.getByTestId("governance-refresh-btn").click()
    await page.getByTestId("platform-governance-panel").waitFor({ state: "visible" })
    assert.equal(await page.getByTestId("merchant-workbench-panel").count(), 0)
    assert.equal(await page.getByTestId("platform-link-site-ops").isVisible(), true)
    assert.equal(await page.getByTestId("platform-link-members").isVisible(), true)

    await page.getByTestId("reject-audit-btn-prod_umb_01").click()
    await page.getByTestId("governance-error").waitFor({ state: "visible" })
    assert.equal(report.network.platformDecisionPosts, 0)
    report.checks.push(
      "platform role reveals audit queue and blocks empty rejection note before network dispatch"
    )

    await page
      .getByTestId("audit-note-input-prod_umb_01")
      .fill("OEKO-TEX certificate OT-2026-88 verified")
    await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="approve-publish-btn-prod_umb_01"]')
      btn.click()
      btn.click()
    })
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="platform-audit-status-prod_umb_01"]')
        ?.textContent?.includes("approved (published)")
    )
    assert.equal(report.network.platformDecisionPosts, 1)
    report.checks.push("double Approve & Publish click dispatches one platform approval decision")

    assert.equal(await page.getByTestId("governance-status").isVisible(), true)

    holdNextAuditsGet = true
    const slowRefresh = page.getByTestId("governance-refresh-btn").click()
    await page.waitForTimeout(40)
    activeRole = "revoked"
    await page.getByTestId("governance-refresh-btn").click()
    await page.getByTestId("governance-error").waitFor({ state: "visible" })
    releaseAuditsGet.resolve()
    await slowRefresh
    await page.waitForTimeout(40)

    assert.equal(await page.getByTestId("platform-governance-panel").count(), 0)
    assert.equal(await page.getByTestId("operator-roles-badge").count(), 0)
    assert.equal(await page.getByTestId("governance-status").count(), 0)
    report.checks.push(
      "401 session revocation racing with an in-flight audit queue fetch wipes capabilities, status banner, and platform audit queue"
    )
  },
})
