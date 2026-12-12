import assert from "node:assert/strict"
import { runIsolatedViteBrowser } from "./harness.mjs"

const syntheticPngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XgLkAAAAASUVORK5CYII="
const syntheticPngBytes = Buffer.from(syntheticPngBase64, "base64")
const sampleToken = `rv1.1769999999999.${"a".repeat(64)}`

await runIsolatedViteBrowser({
  name: "product-reviews-qa-browser",
  appSubdir: "maikede-storefront",
  mountPath: "/__product-reviews-qa",
  htmlTitle: "Isolated storefront reviews and QA",
  rootElementId: "product-reviews-qa-root",
  entrySource: `
    import { useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import ProductReviewsQa from '/src/modules/products/components/product-reviews-qa/index.tsx';
    function Wrapper() {
      const [locale, setLocale] = useState('en');
      return (
        <div>
          <button type="button" onClick={() => setLocale(locale === 'en' ? 'zh' : 'en')}>
            Switch locale
          </button>
          <ProductReviewsQa
            product={{ id: 'prod_01JUMBRELLA', title: 'Windproof Umbrella' }}
            locale={locale}
            apiBaseUrl=""
            publishableKey="pk_isolated_fixture"
          />
        </div>
      );
    }
    createRoot(document.getElementById('product-reviews-qa-root')).render(<Wrapper />);
  `,
  initialReport: { network: { reviewsPost: 0, questionsPost: 0, mediaGet: 0 } },
  async execute({ page, origin, mountPath, report }) {
    let buyerEligible = false
    let reviews = [
      {
        id: "rev_01JINITIAL",
        product_id: "prod_01JUMBRELLA",
        rating: 2,
        title: "Heavy handle",
        content: "Solid ribs in storm.",
        flagged: true,
        author_name: "Verified buyer",
        image_count: 1,
        media: [{ index: 0, token: sampleToken }],
        created_at: "2026-12-12T00:00:00Z",
      },
    ]
    const publishedQuestions = [
      {
        id: "pque_01JPUB",
        product_id: "prod_01JUMBRELLA",
        question: "What is the canopy diameter?",
        answer: "110 cm open diameter.",
        answered_at: "2026-12-12T01:00:00Z",
        verified_purchase: true,
        created_at: "2026-12-12T00:30:00Z",
      },
    ]

    await page.route("**/*", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort("blockedbyclient")
      const respond = (data, status = 200) =>
        route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) })

      if (url.pathname === "/store/products/prod_01JUMBRELLA/reviews" && request.method() === "GET") {
        const avg =
          reviews.reduce((sum, item) => sum + item.rating, 0) / (reviews.length || 1)
        const flagged = reviews.filter((item) => item.flagged).length
        return respond({
          reviews,
          count: reviews.length,
          average_rating: reviews.length ? avg : null,
          flagged_count: flagged,
        })
      }

      if (url.pathname === "/store/products/prod_01JUMBRELLA/reviews" && request.method() === "POST") {
        report.network.reviewsPost++
        if (!buyerEligible) {
          return respond({ message: "Forbidden" }, 403)
        }
        const body = request.postDataJSON()
        assert.equal(Array.isArray(body.images), true)
        assert.equal(body.images.length, 1)
        assert.match(body.images[0], /^data:image\/png;base64,/)
        const created = {
          id: "rev_01JNEW",
          product_id: body.product_id,
          rating: body.rating,
          title: body.title,
          content: body.content,
          flagged: body.rating <= 2,
          author_name: "Verified buyer",
          image_count: 1,
          media: [{ index: 0, token: sampleToken }],
          created_at: "2026-12-12T02:00:00Z",
        }
        reviews = [created, ...reviews]
        return respond({ review: { id: created.id } }, 201)
      }

      if (url.pathname === "/store/questions" && request.method() === "GET") {
        return respond({ questions: publishedQuestions, count: publishedQuestions.length })
      }

      if (url.pathname === "/store/questions" && request.method() === "POST") {
        report.network.questionsPost++
        return respond({ question: { id: "pque_01JPENDING", status: "pending" } }, 201)
      }

      if (
        url.pathname.startsWith("/api/review-media/prod_01JUMBRELLA/") &&
        request.method() === "GET"
      ) {
        if (url.searchParams.get("token") !== sampleToken) {
          return route.fulfill({ status: 404, body: "" })
        }
        report.network.mediaGet++
        return route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
          body: syntheticPngBytes,
        })
      }

      return route.continue()
    })

    await page.goto(`${origin}${mountPath}`)
    await page.getByRole("heading", { name: "Customer reviews", exact: true }).waitFor()
    await page.getByTestId("review-flagged-rev_01JINITIAL").waitFor()

    const renderedImage = page.getByTestId("review-image-rev_01JINITIAL-0")
    await renderedImage.waitFor()
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="review-image-rev_01JINITIAL-0"]')
        return el instanceof HTMLImageElement && el.complete && el.naturalWidth === 1
      }
    )
    assert.ok(report.network.mediaGet >= 1)
    report.checks.push("scoped private review media renders through same-origin proxy without exposing storage keys")

    await page.getByTestId("review-title").fill("Great canopy")
    await page.getByTestId("review-content").fill("Water beads right off.")
    await page.getByTestId("review-submit").click()
    await page.getByTestId("review-error").waitFor()
    assert.match(await page.getByTestId("review-error").innerText(), /purchased this product/i)
    report.checks.push("non-buyer receives clear 403 eligibility feedback")

    await page.getByRole("button", { name: "Switch locale", exact: true }).click()
    await page.getByRole("heading", { name: "已购用户评价", exact: true }).waitFor()

    buyerEligible = true
    await page.getByTestId("review-photos").setInputFiles({
      name: "umbrella-proof.png",
      mimeType: "image/png",
      buffer: syntheticPngBytes,
    })
    await page.getByTestId("review-title").fill("防风效果好")
    await page.getByTestId("review-content").fill("台风天骨架稳固。")
    await page.getByTestId("review-submit").evaluate((button) => {
      button.click()
      button.click()
    })
    await page.getByTestId("review-success").waitFor()
    assert.equal(report.network.reviewsPost, 2)
    await page.getByTestId("review-card-rev_01JNEW").waitFor()
    report.checks.push("bilingual switch and verified buyer photo review submission succeed once")

    await page.getByTestId("question-input").fill("这款晴雨伞折叠后长度是多少厘米？")
    await page.getByTestId("question-submit").click()
    await page.getByTestId("question-success").waitFor()
    assert.equal(report.network.questionsPost, 1)
    assert.equal(await page.getByText("这款晴雨伞折叠后长度是多少厘米？").count(), 0)
    report.checks.push("submitted question stays pending and invisible until moderated")
  },
})
