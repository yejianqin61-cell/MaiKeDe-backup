import assert from "node:assert/strict"
import { runIsolatedViteBrowser } from "./harness.mjs"

await runIsolatedViteBrowser({
  name: "question-moderation-browser",
  mountPath: "/__question-moderation",
  htmlTitle: "Isolated question moderation",
  rootElementId: "question-moderation-root",
  entrySource: `import { createRoot } from 'react-dom/client'; import ProductQuestionsPage from '/src/admin/routes/product-questions/page.tsx'; createRoot(document.getElementById('question-moderation-root')).render(<ProductQuestionsPage />);`,
  initialReport: { network: { list: 0, publish: 0, hide: 0 } },
  async execute({ page, origin, mountPath, report }) {
    let readRevoked = false
    let holdList = false
    const releaseList = Promise.withResolvers()
    let rows = [
      {
        id: "pque_01JQA1",
        product_id: "prod_01JUMBRELLA",
        question: "Does this umbrella block UV rays?",
        answer: null,
        status: "pending",
        answered_at: null,
        created_at: "2026-12-12T01:00:00Z",
      },
      {
        id: "pque_01JQA2",
        product_id: "prod_01JUMBRELLA",
        question: "Spam external promo link?",
        answer: null,
        status: "pending",
        answered_at: null,
        created_at: "2026-12-12T02:00:00Z",
      },
    ]

    await page.route("**/*", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort("blockedbyclient")
      if (!url.pathname.startsWith("/admin/")) return route.continue()
      const respond = (data, status = 200) =>
        route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) })

      if (url.pathname === "/admin/product-questions" && request.method() === "GET") {
        report.network.list++
        if (readRevoked) return respond({ message: "Denied" }, 403)
        const requestedStatus = url.searchParams.get("status") || "pending"
        const filtered = rows.filter((item) => item.status === requestedStatus)
        const snapshot = { questions: filtered, count: filtered.length, limit: 20, offset: 0 }
        if (holdList) {
          holdList = false
          await releaseList.promise
        }
        return respond(snapshot)
      }

      const match = /^\/admin\/product-questions\/(pque_[A-Za-z0-9]+)$/.exec(url.pathname)
      if (match && request.method() === "POST") {
        const id = match[1]
        const body = request.postDataJSON()
        if (body.action === "publish") {
          report.network.publish++
          rows = rows.map((item) =>
            item.id === id
              ? { ...item, status: "published", answer: body.answer, answered_at: "2026-12-12T03:00:00Z" }
              : item
          )
          return respond({ question: { id, status: "published" } })
        }
        if (body.action === "hide") {
          report.network.hide++
          rows = rows.map((item) => (item.id === id ? { ...item, status: "hidden" } : item))
          return respond({ question: { id, status: "hidden" } })
        }
      }
      return respond({ message: "Unexpected route" }, 404)
    })

    await page.goto(`${origin}${mountPath}`)
    await page.getByRole("heading", { name: "Product Questions", exact: true }).waitFor()
    await page.getByText("Does this umbrella block UV rays?").waitFor()

    await page.getByRole("button", { name: "Review question pque_01JQA1" }).click()
    await page.getByLabel("Official answer").fill("hi")
    await page.getByRole("button", { name: "Publish answer", exact: true }).click()
    await page.getByText("Answer must be between 5 and 2000 characters.").waitFor()
    assert.equal(report.network.publish, 0)
    report.checks.push("short answers are rejected before dispatching moderation")

    await page.getByLabel("Official answer").fill("UPF 50+ black coating blocks 99% of UV rays.")
    await page
      .getByRole("button", { name: "Publish answer", exact: true })
      .evaluate((button) => {
        button.click()
        button.click()
      })
    await page.getByRole("button", { name: "Review question pque_01JQA1" }).waitFor({ state: "hidden" })
    assert.equal(report.network.publish, 1)
    report.checks.push("double publish click sends exactly one moderation request")

    holdList = true
    try {
      const pendingGet = page.waitForRequest(
        (req) => req.method() === "GET" && new URL(req.url()).pathname === "/admin/product-questions"
      )
      await page.getByRole("button", { name: "Refresh queue", exact: true }).click()
      await pendingGet
      readRevoked = true
      await page.getByRole("button", { name: "Published", exact: true }).click()
      await page.getByRole("alert").waitFor()
      assert.match(await page.getByRole("alert").innerText(), /do not allow reading product questions/i)
      releaseList.resolve()
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert.equal(await page.getByText("Spam external promo link?").count(), 0)
      report.checks.push("revoked read access clears moderated questions and ignores in-flight responses")
    } finally {
      releaseList.resolve()
    }
  },
})
