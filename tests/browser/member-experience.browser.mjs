import assert from "node:assert/strict"
import { runIsolatedViteBrowser } from "./harness.mjs"

await runIsolatedViteBrowser({
  name: "member-experience-browser",
  appSubdir: "maikede-storefront",
  mountPath: "/__member-experience",
  htmlTitle: "Isolated member persona and coupon portal",
  rootElementId: "member-experience-root",
  entrySource: `
    import { useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import MemberPortalCard from '/src/modules/account/components/member-portal-card/index.tsx';
    function Wrapper() {
      const [locale, setLocale] = useState('en');
      const [accountKey, setAccountKey] = useState('individual');
      return (
        <div>
          <button type="button" onClick={() => setLocale(locale === 'en' ? 'zh' : 'en')}>
            Switch language
          </button>
          <button type="button" onClick={() => setAccountKey(accountKey === 'individual' ? 'enterprise' : 'individual')}>
            Switch persona
          </button>
          <MemberPortalCard
            key={accountKey}
            locale={locale}
            sampleSubtotalMinor={12000}
            currencyCode="usd"
            apiBaseUrl=""
            publishableKey="pk_isolated_fixture"
          />
        </div>
      );
    }
    createRoot(document.getElementById('member-experience-root')).render(<Wrapper />);
  `,
  initialReport: { network: { recFetches: 0, couponChecks: 0 } },
  async execute({ page, origin, mountPath, report }) {
    let activePersona = "individual"
    let sessionRevoked = false

    await page.route("**/*", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort("blockedbyclient")
      const respond = (data, status = 200) =>
        route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) })

      if (url.pathname === "/store/recommendations" && request.method() === "GET") {
        report.network.recFetches++
        if (sessionRevoked) return respond({ message: "Unauthorized" }, 401)
        if (activePersona === "enterprise") {
          return respond({
            segment: "enterprise",
            matched_tags: ["enterprise_buyer", "domain:umbrellas"],
            title_en: "Enterprise Bulk Rainwear Selection",
            title_zh: "企业集采防风伞专享推荐",
            subtitle_en: "OEM branding supported.",
            subtitle_zh: "支持企业印标定制。",
            show_custom_inquiry_cta: true,
            inquiry_entry_href: "/store",
            product_handles: ["storm-golf-umbrella"],
          })
        }
        return respond({
          segment: "individual",
          matched_tags: ["individual_buyer"],
          title_en: "Everyday Retail Essentials",
          title_zh: "日常零售好物精选",
          subtitle_en: "Top household picks.",
          subtitle_zh: "家庭日用优选。",
          show_custom_inquiry_cta: false,
          inquiry_entry_href: "/store",
          product_handles: [],
        })
      }

      if (url.pathname === "/store/coupons/redeem" && request.method() === "POST") {
        report.network.couponChecks++
        if (sessionRevoked) return respond({ message: "Unauthorized" }, 401)
        const body = request.postDataJSON()
        if (body.code === "SAVE15") {
          return respond({
            evaluation: {
              coupon_id: "cpn_1",
              code: "SAVE15",
              kind: "threshold_fixed",
              subtotal_minor: 12000,
              discount_minor: 1500,
              net_payable_minor: 10500,
            },
          })
        }
        return respond({ message: "Coupon not applicable" }, 409)
      }
      return route.continue()
    })

    await page.goto(`${origin}${mountPath}`)
    await page.getByText("Everyday Retail Essentials").waitFor()
    assert.equal(await page.getByTestId("enterprise-inquiry-cta").count(), 0)
    report.checks.push("ordinary retail account sees retail recommendations without enterprise inquiry CTA")

    activePersona = "enterprise"
    await page.getByRole("button", { name: "Switch persona", exact: true }).click()
    await page.getByText("Enterprise Bulk Rainwear Selection").waitFor()
    await page.getByTestId("enterprise-inquiry-cta").waitFor()
    await page.getByRole("button", { name: "Switch language", exact: true }).click()
    await page.getByText("企业集采防风伞专享推荐").waitFor()
    assert.match(await page.getByTestId("enterprise-inquiry-cta").innerText(), /发起企业定制询价/)
    report.checks.push("enterprise account sees tailored recommendations and bilingual custom inquiry entry")

    await page.getByTestId("portal-coupon-input").fill("save15")
    await page.getByTestId("portal-coupon-submit").evaluate((btn) => {
      btn.click()
      btn.click()
    })
    await page.getByTestId("portal-coupon-result").waitFor()
    assert.equal(report.network.couponChecks, 1)
    assert.match(await page.getByTestId("portal-coupon-result").innerText(), /USD 15\.00 → USD 105\.00/)
    report.checks.push("coupon preview verifies threshold discount once without duplicate dispatch")

    sessionRevoked = true
    await page.getByTestId("portal-coupon-input").fill("SAVE15")
    await page.getByTestId("portal-coupon-submit").click()
    await page.getByTestId("portal-coupon-error").waitFor()
    assert.equal(await page.getByTestId("enterprise-inquiry-cta").count(), 0)
    report.checks.push("401 session revocation clears personalized persona state and coupon preview")
  },
})
