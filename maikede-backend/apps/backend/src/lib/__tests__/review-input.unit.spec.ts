/**
 * R-4 (评价与问答) input boundary and image-link checks.
 *
 * These cover what decides whether a review's image, a review body or a
 * question is accepted, and whether an image link may be minted. The
 * store-side identity and purchase checks run inside a workflow against real
 * modules; they are covered by the HTTP acceptance check
 * (docs/tasks/phase-b2/r4-reviews-backend.md).
 */
import { createHash } from "node:crypto"
import { PassThrough, Readable } from "node:stream"
import {
  MAX_IMAGE_BYTES,
  decodeImageDataUrl,
  needsFlag,
  sanitizeQuestion,
  validateQuestionBody,
  validateReviewBody,
} from "../review-input"
import { mintReviewMediaToken, reviewMediaType, verifyReviewMediaToken } from "../review-public"
import { toPublicReview } from "../review-store"
import { POST as postRetiredImages } from "../../api/store/products/[id]/reviews/images/route"
import { GET as getReviewMedia } from "../../api/store/products/[id]/reviews/[review_id]/media/[index]/route"

const png = (extra = 0) =>
  `data:image/png;base64,${Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(extra, 7),
  ]).toString("base64")}`

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 3)]).toString("base64")
const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]).toString("base64")

const validReview = (overrides: Record<string, unknown> = {}) => ({
  product_id: "prod_123",
  rating: 5,
  title: "Great tent",
  content: "Held up in wind and rain.",
  images: [png()],
  ...overrides,
})

describe("decodeImageDataUrl", () => {
  it("accepts well-formed jpeg, png and webp data URLs", () => {
    expect(Buffer.isBuffer(decodeImageDataUrl(png()))).toBe(true)
    expect(Buffer.isBuffer(decodeImageDataUrl(`data:image/jpeg;base64,${jpeg}`))).toBe(true)
    expect(Buffer.isBuffer(decodeImageDataUrl(`data:image/webp;base64,${webp}`))).toBe(true)
  })

  it("rejects an arbitrary URL, a non-image data URL and a text payload", () => {
    for (const value of [
      "https://evil.example.com/track.gif",
      "javascript:alert(1)",
      "file:///C:/Windows/System32/win.ini",
      "data:text/html;base64,PHNjcmlwdD4=",
      "data:image/png;base64,",
      "",
    ]) {
      expect(typeof decodeImageDataUrl(value)).toBe("string")
    }
    expect(typeof decodeImageDataUrl(undefined)).toBe("string")
  })

  it("rejects bytes that do not match the declared image type", () => {
    const fake = Buffer.from("not an image at all, pretend jpeg").toString("base64")
    expect(decodeImageDataUrl(`data:image/jpeg;base64,${fake}`)).toMatch(/not a valid image\/jpeg/)
    // A real PNG presented as a JPEG is still a mismatch.
    const pngAsJpeg = /^data:image\/png;base64,(.+)$/.exec(png())![1]
    expect(decodeImageDataUrl(`data:image/jpeg;base64,${pngAsJpeg}`)).toMatch(/not a valid image\/jpeg/)
  })

  it("rejects an image over the size cap", () => {
    const oversize = png(MAX_IMAGE_BYTES)
    expect(decodeImageDataUrl(oversize)).toMatch(/exceeds/)
  })
})

describe("validateReviewBody", () => {
  it("accepts a bounded review and normalises its text", () => {
    const parsed = validateReviewBody(validReview({ title: "  Great   tent ", images: [] }))
    expect("value" in parsed).toBe(true)
    if ("value" in parsed) {
      expect(parsed.value.title).toBe("Great tent")
      expect(parsed.value.images).toEqual([])
    }
  })

  it("refuses fields that would try to set the author, order or status", () => {
    for (const extra of [{ customer_id: "cus_fake" }, { order_id: "order_1" }, { status: "published" }]) {
      const parsed = validateReviewBody(validReview(extra))
      expect("issues" in parsed).toBe(true)
    }
  })

  it("refuses a rating outside 1-5, a missing product and too many images", () => {
    for (const body of [
      validReview({ rating: 0 }),
      validReview({ rating: 6 }),
      validReview({ rating: 3.5 }),
      validReview({ rating: "5" }),
      validReview({ product_id: "" }),
      validReview({ title: "" }),
      validReview({ images: [png(), png(), png(), png()] }),
      validReview({ images: ["https://evil.example.com/x.png"] }),
    ]) {
      expect("issues" in validateReviewBody(body)).toBe(true)
    }
  })

  it("treats a body that is not an object or has sparse image holes as invalid", () => {
    expect("issues" in validateReviewBody(null)).toBe(true)
    expect("issues" in validateReviewBody([])).toBe(true)
    expect("issues" in validateReviewBody(new Date())).toBe(true)
    const sparse = Array(2)
    sparse[1] = png()
    const parsedSparse = validateReviewBody(validReview({ images: sparse }))
    expect("issues" in parsedSparse).toBe(true)
  })
})

describe("needsFlag", () => {
  it("flags ratings of 2 or below only", () => {
    expect([1, 2, 3, 4, 5].map(needsFlag)).toEqual([true, true, false, false, false])
  })
})

describe("question input", () => {
  it("trims and bounds a question", () => {
    expect(sanitizeQuestion("  How   waterproof is it? ")).toEqual({ text: "How waterproof is it?" })
    expect(typeof sanitizeQuestion("hi")).toBe("string")
    expect(typeof sanitizeQuestion("x".repeat(2001))).toBe("string")
    expect(typeof sanitizeQuestion(42)).toBe("string")
  })

  it("refuses an author or status smuggled into the question body", () => {
    expect("issues" in validateQuestionBody({ product_id: "prod_1", question: "Is it red?", asker_id: "cus_1" })).toBe(true)
    expect("issues" in validateQuestionBody({ product_id: "", question: "Is it red?" })).toBe(true)
    expect(validateQuestionBody({ product_id: "prod_1", question: "Is it red?" })).toEqual({
      value: { product_id: "prod_1", question: "Is it red?" },
    })
  })
})

describe("image link token and scoped media stream", () => {
  const secretValue = "0123456789abcdef0123456789abcdef"
  const before = process.env.REVIEW_IMAGE_SECRET
  const baseScope = {
    productId: "prod_01JTESTPRODUCT",
    reviewId: "rev_01JTESTREVIEW",
    index: 0,
    key: "private-1-review-anon.png",
  }

  beforeEach(() => {
    process.env.REVIEW_IMAGE_SECRET = secretValue
  })

  afterAll(() => {
    if (before === undefined) delete process.env.REVIEW_IMAGE_SECRET
    else process.env.REVIEW_IMAGE_SECRET = before
  })

  it("verifies only for the exact product, review, index and storage key it was minted for", () => {
    const now = 1_760_000_000_000
    const token = mintReviewMediaToken(baseScope, now)
    expect(typeof token).toBe("string")
    expect(verifyReviewMediaToken(baseScope, token!, now)).toBe(true)
    expect(verifyReviewMediaToken({ ...baseScope, productId: "prod_OTHER" }, token!, now)).toBe(false)
    expect(verifyReviewMediaToken({ ...baseScope, reviewId: "rev_OTHER" }, token!, now)).toBe(false)
    expect(verifyReviewMediaToken({ ...baseScope, index: 1 }, token!, now)).toBe(false)
    expect(verifyReviewMediaToken({ ...baseScope, key: "private-2-review-anon.png" }, token!, now)).toBe(false)
  })

  it("expires, rejects far-future timestamps, requires a 32-byte secret and uses HMAC", () => {
    const now = 1_760_000_000_000
    const token = mintReviewMediaToken(baseScope, now)!
    expect(verifyReviewMediaToken(baseScope, token, now + 5 * 60 * 1000)).toBe(false)
    expect(verifyReviewMediaToken(baseScope, token, now - 1000)).toBe(false)
    expect(verifyReviewMediaToken(baseScope, token.replace(/[0-9a-f]{8}$/, "deadbeef"), now)).toBe(false)
    expect(verifyReviewMediaToken(baseScope, "not-a-token", now)).toBe(false)

    const [, expiry, signature] = token.split(".")
    const unkeyed = createHash("sha256")
      .update(JSON.stringify(["review-media/v1", baseScope.productId, baseScope.reviewId, baseScope.index, baseScope.key, Number(expiry)]))
      .digest("hex")
    expect(signature).not.toBe(unkeyed)

    process.env.REVIEW_IMAGE_SECRET = "too-short-secret"
    expect(mintReviewMediaToken(baseScope, now)).toBeUndefined()
    expect(verifyReviewMediaToken(baseScope, token, now)).toBe(false)
    expect(reviewMediaType("review-1.png")).toBe("image/png")
    expect(reviewMediaType("review-1.JPG")).toBe("image/jpeg")
    expect(reviewMediaType("review-1.webp")).toBe("image/webp")
    expect(reviewMediaType("review-1.svg")).toBeUndefined()
    expect(reviewMediaType("review-1\u0000.png")).toBeUndefined()
  })

  it("projects public reviews with scoped media tokens only and retires the legacy exchange route", async () => {
    const projected = toPublicReview({
      id: baseScope.reviewId,
      product_id: baseScope.productId,
      customer_id: "cus_secret_author",
      rating: 4,
      title: "Umbrella",
      content: "Solid ribs",
      flagged: false,
      images: [baseScope.key, "bad.svg"],
      created_at: "2026-12-11T00:00:00.000Z",
    })
    expect(projected).not.toHaveProperty("image_ids")
    expect(projected).not.toHaveProperty("image_token")
    expect(JSON.stringify(projected)).not.toContain(baseScope.key)
    expect(JSON.stringify(projected)).not.toContain("cus_secret_author")
    expect(projected.image_count).toBe(1)
    expect(projected.media).toHaveLength(1)
    expect(projected.media[0].index).toBe(0)

    delete process.env.REVIEW_IMAGE_SECRET
    const withoutSecret = toPublicReview({
      id: baseScope.reviewId,
      product_id: baseScope.productId,
      rating: 4,
      title: "Umbrella",
      content: "Solid ribs",
      flagged: false,
      images: [baseScope.key],
      created_at: "2026-12-11T00:00:00.000Z",
    })
    expect(withoutSecret.image_count).toBe(1)
    expect(withoutSecret.media).toEqual([])

    const headers: Record<string, string> = {}
    let retiredCode = 0
    let retiredBody: unknown = null
    await postRetiredImages({} as never, {
      setHeader: (name: string, val: string) => { headers[name.toLowerCase()] = val },
      status: (code: number) => ({ json: (payload: unknown) => { retiredCode = code; retiredBody = payload } }),
    } as never)
    expect(retiredCode).toBe(410)
    expect(headers["cache-control"]).toBe("no-store")
    expect(retiredBody).toEqual({ message: "Refresh the review for its current image access token." })
  })

  it("streams private review media only for valid public scopes within the byte limit", async () => {
    const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
    const token = mintReviewMediaToken(baseScope)!
    let reviewRow: Record<string, unknown> | undefined = {
      id: baseScope.reviewId,
      product_id: baseScope.productId,
      status: "published",
      images: [baseScope.key],
    }
    let streamBytes: Buffer = payload
    const makeScope = () => ({
      resolve: (tokenKey: unknown) => {
        if (tokenKey === "review") {
          return {
            listReviews: async (filter: { id: string; product_id: string }) =>
              reviewRow && reviewRow.id === filter.id && reviewRow.product_id === filter.product_id ? [reviewRow] : [],
          }
        }
        return {
          getDownloadStream: async (requestedKey: string) => {
            expect(requestedKey).toBe(baseScope.key)
            return Readable.from([new Uint8Array(streamBytes)])
          },
        }
      },
    })

    const headers: Record<string, string> = {}
    const sink = new PassThrough()
    const chunks: Buffer[] = []
    sink.on("data", (chunk) => chunks.push(Buffer.from(chunk)))
    Object.assign(sink, {
      setHeader: (name: string, val: string) => { headers[name.toLowerCase()] = val },
    })

    await getReviewMedia({
      params: { id: baseScope.productId, review_id: baseScope.reviewId, index: "0" },
      query: { token },
      scope: makeScope(),
    } as never, sink as never)

    expect(Buffer.concat(chunks)).toEqual(payload)
    expect(headers["content-type"]).toBe("image/png")
    expect(headers["cache-control"]).toBe("no-store")
    expect(headers["x-content-type-options"]).toBe("nosniff")

    await expect(getReviewMedia({
      params: { id: "prod_WRONG", review_id: baseScope.reviewId, index: "0" },
      query: { token },
      scope: makeScope(),
    } as never, new PassThrough() as never)).rejects.toThrow()

    reviewRow = { ...reviewRow, status: "pending" }
    const nopSink = Object.assign(new PassThrough(), { setHeader: () => undefined })
    await expect(getReviewMedia({
      params: { id: baseScope.productId, review_id: baseScope.reviewId, index: "0" },
      query: { token },
      scope: makeScope(),
    } as never, nopSink as never)).rejects.toThrow(/not found/i)

    reviewRow = { id: baseScope.reviewId, product_id: baseScope.productId, status: "flagged", images: [baseScope.key] }
    streamBytes = Buffer.alloc(MAX_IMAGE_BYTES + 1, 9)
    const oversizeSink = Object.assign(new PassThrough(), { setHeader: () => undefined })
    await expect(getReviewMedia({
      params: { id: baseScope.productId, review_id: baseScope.reviewId, index: "0" },
      query: { token },
      scope: makeScope(),
    } as never, oversizeSink as never)).rejects.toThrow(/not found/i)

    streamBytes = Buffer.from("<html>not-a-png</html>")
    const mismatchHeaders: Record<string, string> = {}
    const mismatchChunks: Buffer[] = []
    const mismatchSink = new PassThrough()
    mismatchSink.on("data", (chunk) => mismatchChunks.push(Buffer.from(chunk)))
    Object.assign(mismatchSink, {
      setHeader: (name: string, val: string) => { mismatchHeaders[name.toLowerCase()] = val },
    })
    await expect(getReviewMedia({
      params: { id: baseScope.productId, review_id: baseScope.reviewId, index: "0" },
      query: { token },
      scope: makeScope(),
    } as never, mismatchSink as never)).rejects.toThrow(/not found/i)
    expect(mismatchChunks).toHaveLength(0)
    expect(mismatchHeaders["content-type"]).toBeUndefined()
    expect(verifyReviewMediaToken(baseScope, token, Number.NaN)).toBe(false)
    expect(reviewMediaType("../private-1-review-anon.png")).toBeUndefined()
  })
})
