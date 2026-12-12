import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { enforceReviewPayloadLimit } from "../../api/middlewares"
import {
  exceedsReviewRequestByteLimit,
  MAX_REVIEW_REQUEST_BYTES,
  validateReviewBody,
} from "../../lib/review-input"
import { REVIEW_MODULE } from "../../modules/review"
import { runBoundedReviewCreation } from "../review"

const validPng = () =>
  `data:image/png;base64,${Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
  ]).toString("base64")}`

function createInMemoryReviewHarness({
  failOnFileUploadAttempt = 0,
  failOnLinkStep = false,
  failOnPublish = false,
}: {
  failOnFileUploadAttempt?: number
  failOnLinkStep?: boolean
  failOnPublish?: boolean
} = {}) {
  const storedFiles = new Map<string, { filename: string; content: string }>()
  storedFiles.set("other-customer-existing.png", {
    filename: "review-existing.png",
    content: "untouched",
  })

  const reviewRows = new Map<
    string,
    {
      id: string
      customer_id: string
      product_id: string
      status: "pending" | "published" | "flagged"
      images: string[]
      rating: number
    }
  >()
  const uniquePairs = new Map<string, string>()
  const activeLinks = new Set<string>()
  let uploadCalls = 0
  let rowSeq = 0

  const container = {
    resolve(token: string) {
      if (token === ContainerRegistrationKeys.QUERY) {
        return {
          async graph({ entity, filters }: { entity: string; filters: Record<string, string> }) {
            if (entity === "customer") {
              return { data: filters.id === "cus_buyer" ? [{ id: "cus_buyer" }] : [] }
            }
            if (entity === "product") {
              return { data: filters.id === "prod_umbrella" ? [{ id: "prod_umbrella" }] : [] }
            }
            if (entity === "order") {
              return {
                data:
                  filters.customer_id === "cus_buyer"
                    ? [{ id: "ord_1", items: [{ product_id: "prod_umbrella" }] }]
                    : [],
              }
            }
            return { data: [] }
          },
        }
      }
      if (token === REVIEW_MODULE) {
        return {
          async createUniqueReview(input: {
            customer_id: string
            product_id: string
            rating: number
            images: string[]
            status: "pending" | "published" | "flagged"
          }) {
            const pair = `${input.customer_id}::${input.product_id}`
            if (uniquePairs.has(pair)) {
              throw new MedusaError(MedusaError.Types.CONFLICT, "You have already reviewed this product")
            }
            const id = `rev_${++rowSeq}`
            uniquePairs.set(pair, id)
            reviewRows.set(id, {
              id,
              customer_id: input.customer_id,
              product_id: input.product_id,
              status: input.status,
              images: [...input.images],
              rating: input.rating,
            })
            return { id }
          },
          async publishReservedReview(
            id: string,
            input: { images: string[]; status: "published" | "flagged" }
          ) {
            if (failOnPublish) {
              throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Simulated publish failure")
            }
            const existing = reviewRows.get(id)
            if (!existing || existing.status !== "pending") {
              throw new MedusaError(MedusaError.Types.CONFLICT, "Reserved review is not eligible for publication")
            }
            existing.images = [...input.images]
            existing.status = input.status
            return { id }
          },
          async deletePendingReview(id: string) {
            const existing = reviewRows.get(id)
            if (!existing || existing.status !== "pending") {
              return false
            }
            reviewRows.delete(id)
            uniquePairs.delete(`${existing.customer_id}::${existing.product_id}`)
            return true
          },
        }
      }
      if (token === Modules.FILE) {
        return {
          async createFiles(
            items: Array<{ filename: string; mimeType: string; content: string; access: "private" }>
          ) {
            uploadCalls++
            if (failOnFileUploadAttempt > 0 && uploadCalls === failOnFileUploadAttempt) {
              throw new Error("Simulated storage write failure")
            }
            return items.map((item) => {
              const key = `private-${uploadCalls}-${item.filename}`
              storedFiles.set(key, { filename: item.filename, content: item.content })
              return { id: key }
            })
          },
          async deleteFiles(ids: string[]) {
            for (const id of ids) {
              storedFiles.delete(id)
            }
          },
        }
      }
      if (token === ContainerRegistrationKeys.LINK) {
        return {
          async create(payload: Record<string, Record<string, string>>) {
            if (failOnLinkStep) {
              throw new Error("Simulated link failure")
            }
            activeLinks.add(JSON.stringify(payload))
          },
          async dismiss(payload: Record<string, Record<string, string>>) {
            activeLinks.delete(JSON.stringify(payload))
          },
        }
      }
      throw new Error(`Unexpected token: ${token}`)
    },
  }

  return { container, storedFiles, reviewRows, activeLinks, getUploadCalls: () => uploadCalls }
}

describe("bounded review image creation and compensation", () => {
  it("reserves uniqueness before uploading so 8 racing image submissions store exactly one file", async () => {
    const harness = createInMemoryReviewHarness()
    const outcomes = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        runBoundedReviewCreation(harness.container, {
          customer_id: "cus_buyer",
          product_id: "prod_umbrella",
          rating: 5,
          title: "Sturdy canopy",
          content: "Survived heavy rain.",
          images: [validPng()],
        })
      )
    )

    const succeeded = outcomes.filter((item) => item.status === "fulfilled")
    const rejected = outcomes.filter((item) => item.status === "rejected")
    expect(succeeded).toHaveLength(1)
    expect(rejected).toHaveLength(7)
    for (const failure of rejected) {
      expect((failure as PromiseRejectedResult).reason).toMatchObject({
        type: MedusaError.Types.CONFLICT,
      })
    }
    expect(harness.getUploadCalls()).toBe(1)
    expect(harness.storedFiles.size).toBe(2)
    expect(harness.storedFiles.has("other-customer-existing.png")).toBe(true)
    const [published] = [...harness.reviewRows.values()]
    expect(published.status).toBe("published")
    expect(published.images).toHaveLength(1)
  })

  it("cleans up the first uploaded file and pending reservation when the second file fails, leaving other customers untouched and allowing retry", async () => {
    const harness = createInMemoryReviewHarness({ failOnFileUploadAttempt: 2 })
    await expect(
      runBoundedReviewCreation(harness.container, {
        customer_id: "cus_buyer",
        product_id: "prod_umbrella",
        rating: 2,
        title: "Handle scratch",
        content: "Arrived with a mark.",
        images: [validPng(), validPng()],
      })
    ).rejects.toThrow(/Simulated storage write failure/)

    expect([...harness.storedFiles.keys()]).toEqual(["other-customer-existing.png"])
    expect(harness.reviewRows.size).toBe(0)
    expect(harness.activeLinks.size).toBe(0)

    const retry = await runBoundedReviewCreation(harness.container, {
      customer_id: "cus_buyer",
      product_id: "prod_umbrella",
      rating: 2,
      title: "Handle scratch",
      content: "Arrived with a mark.",
      images: [validPng()],
    })
    expect(typeof retry.review.id).toBe("string")
    expect(harness.reviewRows.get(retry.review.id)?.status).toBe("flagged")
    expect(harness.storedFiles.size).toBe(2)
  })

  it("cleans up uploaded files, links and pending reservation when linking or publication fails", async () => {
    const linkFailHarness = createInMemoryReviewHarness({ failOnLinkStep: true })
    await expect(
      runBoundedReviewCreation(linkFailHarness.container, {
        customer_id: "cus_buyer",
        product_id: "prod_umbrella",
        rating: 4,
        title: "Good",
        content: "Nice umbrella.",
        images: [validPng(), validPng()],
      })
    ).rejects.toThrow(/Simulated link failure/)
    expect([...linkFailHarness.storedFiles.keys()]).toEqual(["other-customer-existing.png"])
    expect(linkFailHarness.reviewRows.size).toBe(0)

    const publishFailHarness = createInMemoryReviewHarness({ failOnPublish: true })
    await expect(
      runBoundedReviewCreation(publishFailHarness.container, {
        customer_id: "cus_buyer",
        product_id: "prod_umbrella",
        rating: 4,
        title: "Good",
        content: "Nice umbrella.",
        images: [validPng()],
      })
    ).rejects.toThrow(/Simulated publish failure/)
    expect([...publishFailHarness.storedFiles.keys()]).toEqual(["other-customer-existing.png"])
    expect(publishFailHarness.reviewRows.size).toBe(0)
    expect(publishFailHarness.activeLinks.size).toBe(0)
  })

  it("rejects requests over 22 MiB, duplicate content-length headers or more than 3 images before storing anything", () => {
    expect(exceedsReviewRequestByteLimit(undefined)).toBe(false)
    expect(exceedsReviewRequestByteLimit(String(MAX_REVIEW_REQUEST_BYTES))).toBe(false)
    expect(exceedsReviewRequestByteLimit(String(MAX_REVIEW_REQUEST_BYTES + 1))).toBe(true)
    expect(exceedsReviewRequestByteLimit(["120", "120"])).toBe(true)
    expect(exceedsReviewRequestByteLimit("-5")).toBe(true)
    expect(exceedsReviewRequestByteLimit("0x10")).toBe(true)
    expect(exceedsReviewRequestByteLimit("1e5")).toBe(true)
    expect(exceedsReviewRequestByteLimit("+10")).toBe(true)
    expect(exceedsReviewRequestByteLimit("0120")).toBe(true)
    expect(exceedsReviewRequestByteLimit("")).toBe(true)
    expect(exceedsReviewRequestByteLimit("   ")).toBe(true)

    let statusCode = 0
    let jsonBody: unknown = null
    let nextCalled = false
    enforceReviewPayloadLimit(
      { headers: { "content-length": String(MAX_REVIEW_REQUEST_BYTES + 1024) } } as never,
      {
        status: (code: number) => ({
          json: (payload: unknown) => {
            statusCode = code
            jsonBody = payload
          },
        }),
      } as never,
      (() => {
        nextCalled = true
      }) as never
    )
    expect(statusCode).toBe(413)
    expect(nextCalled).toBe(false)
    expect(jsonBody).toEqual({ message: "Review request exceeds the 22 MiB limit" })

    const fourImages = validateReviewBody({
      product_id: "prod_umbrella",
      rating: 5,
      title: "Too many photos",
      content: "Four attachments",
      images: [validPng(), validPng(), validPng(), validPng()],
    })
    expect("issues" in fourImages).toBe(true)
  })
})
