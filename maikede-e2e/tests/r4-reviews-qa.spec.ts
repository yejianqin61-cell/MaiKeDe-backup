import { test, expect, type APIRequestContext } from "@playwright/test"

import {
  BACKEND_URL,
  CATALOG_HANDLE,
  COUNTRY_CODE,
  publishableKey,
} from "./support/env"

const storeHeaders = () => ({
  "x-publishable-api-key": publishableKey(),
})

async function getCatalogSampleProductId(
  request: APIRequestContext
): Promise<string> {
  const res = await request.get(
    `${BACKEND_URL}/store/products?handle=${CATALOG_HANDLE}&fields=id,handle,title`,
    { headers: storeHeaders() }
  )
  expect(res.status(), "GET /store/products for sample product").toBe(200)
  const body = await res.json()
  const product = (body.products ?? [])[0] as { id: string } | undefined
  expect(product?.id, `${CATALOG_HANDLE} product id must exist`).toBeTruthy()
  return product!.id
}

test.describe("Phase 2 R-4 Reviews & Q&A Verification", () => {
  let productId = ""
  let apiQuestionText = ""

  test("API: GET /store/products/:id/reviews, POST /store/questions, GET /store/questions?product_id=:id", async ({
    request,
  }) => {
    productId = await getCatalogSampleProductId(request)

    // 1. Publishable key enforcement on GET /store/products/:id/reviews
    const missingKeyReviews = await request.get(
      `${BACKEND_URL}/store/products/${productId}/reviews`
    )
    expect(missingKeyReviews.status()).toBe(400)

    // 2. Public reviews read
    const reviewsRes = await request.get(
      `${BACKEND_URL}/store/products/${productId}/reviews`,
      { headers: storeHeaders() }
    )
    expect(reviewsRes.status()).toBe(200)
    const reviewsBody = await reviewsRes.json()
    expect(Array.isArray(reviewsBody.reviews)).toBe(true)
    expect(typeof reviewsBody.count).toBe("number")
    expect(typeof reviewsBody.limit).toBe("number")
    expect(typeof reviewsBody.offset).toBe("number")
    expect(typeof reviewsBody.flagged_count).toBe("number")
    expect(
      reviewsBody.average_rating === null ||
        typeof reviewsBody.average_rating === "number"
    ).toBe(true)

    const reviewsRaw = JSON.stringify(reviewsBody)
    expect(reviewsRaw).not.toContain("customer_id")
    expect(reviewsRaw).not.toContain("email")
    expect(reviewsRaw).not.toContain("_hash")
    expect(reviewsRaw).not.toContain("access_key")

    // 3. Unauthenticated review creation is rejected
    const unauthReviewRes = await request.post(
      `${BACKEND_URL}/store/products/${productId}/reviews`,
      {
        headers: storeHeaders(),
        data: {
          product_id: productId,
          rating: 5,
          title: "Unauthorized attempt",
          content: "Should fail without customer auth.",
        },
      }
    )
    expect([401, 403]).toContain(unauthReviewRes.status())

    // 4. Q&A validation & publishable key checks
    const missingKeyQuestions = await request.get(
      `${BACKEND_URL}/store/questions?product_id=${productId}`
    )
    expect(missingKeyQuestions.status()).toBe(400)

    const missingProductId = await request.get(
      `${BACKEND_URL}/store/questions`,
      { headers: storeHeaders() }
    )
    expect(missingProductId.status()).toBe(400)

    const forgedAskerRes = await request.post(`${BACKEND_URL}/store/questions`, {
      headers: storeHeaders(),
      data: {
        product_id: productId,
        question: "Does this reject forged asker_id?",
        asker_id: "cus_forged_123",
      },
    })
    expect(forgedAskerRes.status()).toBe(400)

    // 5. Guest question creation (POST /store/questions)
    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`
    apiQuestionText = `E2E API Question ${uniqueSuffix}: Is the jacket machine washable?`

    const createQuestionRes = await request.post(
      `${BACKEND_URL}/store/questions`,
      {
        headers: storeHeaders(),
        data: {
          product_id: productId,
          question: apiQuestionText,
        },
      }
    )
    expect(createQuestionRes.status()).toBe(201)
    const createdQuestionBody = await createQuestionRes.json()
    expect(createdQuestionBody.question?.id).toBeTruthy()
    expect(createdQuestionBody.question?.status).toBe("published")

    // 6. Public Q&A read (GET /store/questions?product_id=:id)
    const getQuestionsRes = await request.get(
      `${BACKEND_URL}/store/questions?product_id=${productId}`,
      { headers: storeHeaders() }
    )
    expect(getQuestionsRes.status()).toBe(200)
    const questionsBody = await getQuestionsRes.json()
    expect(Array.isArray(questionsBody.questions)).toBe(true)

    const createdItem = (questionsBody.questions as Array<Record<string, unknown>>).find(
      (q) => q.id === createdQuestionBody.question.id
    )
    expect(createdItem).toBeTruthy()
    expect(createdItem?.question).toBe(apiQuestionText)
    expect(createdItem?.product_id).toBe(productId)
    expect(createdItem?.verified_purchase).toBe(false)

    const questionsRaw = JSON.stringify(questionsBody)
    expect(questionsRaw).not.toContain("asker_id")
    expect(questionsRaw).not.toContain("email")

    console.log(
      `[evidence] R-4 API verified product=${productId}, question_id=${createdQuestionBody.question.id}`
    )
  })

  test("UI: Product detail page renders Reviews & Q&A and allows submitting a question", async ({
    page,
  }) => {
    await page.goto(`/${COUNTRY_CODE}/products/${CATALOG_HANDLE}`, {
      waitUntil: "domcontentloaded",
    })

    const section = page.getByTestId("product-reviews-qa-section")
    await expect(section).toBeVisible()
    await expect(page.getByTestId("product-reviews-qa")).toBeVisible()

    // Reviews UI check
    await expect(page.getByTestId("average-rating")).toBeVisible()
    await expect(page.getByTestId("review-form")).toBeVisible()
    await expect(page.getByTestId("review-rating-input")).toBeVisible()
    await expect(page.getByTestId("review-title-input")).toBeVisible()
    await expect(page.getByTestId("review-content-input")).toBeVisible()
    await expect(page.getByTestId("review-submit-button")).toBeVisible()

    const reviewsEmpty = page.getByTestId("reviews-empty")
    const reviewsList = page.getByTestId("reviews-list")
    await expect(reviewsEmpty.or(reviewsList)).toBeVisible()

    // Unauthenticated review submission should display server error rather than failing silently
    await page.getByTestId("review-rating-input").fill("5")
    await page.getByTestId("review-title-input").fill("Guest review check")
    await page
      .getByTestId("review-content-input")
      .fill("Testing unauthenticated review submission error handling.")
    const reviewPostPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/store/products/") &&
        res.url().includes("/reviews") &&
        res.request().method() === "POST"
    )
    await page.getByTestId("review-submit-button").click()
    const reviewPostRes = await reviewPostPromise
    expect([401, 403]).toContain(reviewPostRes.status())
    await expect(page.getByTestId("review-error")).toBeVisible()

    // Q&A UI check: API-created question should be rendered
    await expect(page.getByTestId("question-form")).toBeVisible()
    await expect(page.getByTestId("questions-list")).toBeVisible()
    if (apiQuestionText) {
      await expect(page.getByTestId("questions-list")).toContainText(
        apiQuestionText
      )
    }

    // Submit a question through the UI form
    const uiQuestionText = `E2E UI Question ${Date.now()}: What fabric weight is used?`
    await page.getByTestId("question-input").fill(uiQuestionText)

    const questionPostPromise = page.waitForResponse(
      (res) =>
        res.url().endsWith("/store/questions") &&
        res.request().method() === "POST"
    )
    await page.getByTestId("question-submit-button").click()
    const questionPostRes = await questionPostPromise
    expect(questionPostRes.status()).toBe(201)

    await expect(page.getByTestId("question-success")).toBeVisible()
    await expect(page.getByTestId("questions-list")).toContainText(
      uiQuestionText
    )

    // Reload page and confirm persistence
    await page.reload({ waitUntil: "domcontentloaded" })
    await expect(page.getByTestId("questions-list")).toContainText(
      uiQuestionText
    )

    console.log(`[evidence] R-4 UI verified question persisted: ${uiQuestionText}`)
  })
})
