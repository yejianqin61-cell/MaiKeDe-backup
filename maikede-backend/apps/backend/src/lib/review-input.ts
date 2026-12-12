// Input boundary checks for R-4 (评价与问答), kept as plain functions so a
// unit test can exercise them without a database.
//
// Review images arrive as data URLs, the same URL shape Medusa's own admin
// upload route returns ("data:image/png;base64,..."). Only a well-formed
// raster-image data URL of an allowed type, whose bytes match the declared
// type, under a size cap, is accepted; any other URL (http(s), file:,
// javascript:, data:text) or a mismatched payload is rejected.

export const MAX_REVIEW_IMAGES = 3
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const MAX_REVIEW_REQUEST_BYTES = 22 * 1024 * 1024
export const MAX_QUESTION_LENGTH = 2000
export const MAX_TITLE_LENGTH = 120
export const MAX_CONTENT_LENGTH = 5000

export function exceedsReviewRequestByteLimit(contentLengthHeader: unknown): boolean {
  if (contentLengthHeader === undefined || contentLengthHeader === null) {
    return false
  }
  const values = Array.isArray(contentLengthHeader) ? contentLengthHeader : [contentLengthHeader]
  if (values.length !== 1) return true
  const raw = values[0]
  if (typeof raw === "number") {
    return !Number.isSafeInteger(raw) || raw < 0 || Object.is(raw, -0) || raw > MAX_REVIEW_REQUEST_BYTES
  }
  if (typeof raw !== "string") return true
  const match = /^[ \t]*(0|[1-9]\d*)[ \t]*$/.exec(raw)
  if (!match) return true
  const parsed = Number(match[1])
  return !Number.isSafeInteger(parsed) || parsed > MAX_REVIEW_REQUEST_BYTES
}

export type ReviewInputIssue = { path: string; message: string }
export type Validated<T> = { value: T } | { issues: ReviewInputIssue[] }

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const
export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number]

const MAX_ENCODED_IMAGE_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4
const DATA_URL_PREFIX_RE = /^data:(image\/jpeg|image\/png|image\/webp);base64,/
const DATA_URL_RE = /^data:(image\/jpeg|image\/png|image\/webp);base64,([A-Za-z0-9+/]+={0,2})$/

export function matchesMagicBytes(type: AllowedImageType, bytes: Buffer): boolean {
  switch (type) {
    case "image/jpeg":
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    case "image/png":
      return (
        bytes.length >= 8 &&
        bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      )
    case "image/webp":
      return (
        bytes.length >= 12 &&
        bytes.subarray(0, 4).toString("latin1") === "RIFF" &&
        bytes.subarray(8, 12).toString("latin1") === "WEBP"
      )
  }
}

/** The decoded bytes of an accepted image data URL, or a rejection message. */
export function decodeImageDataUrl(value: unknown): Buffer | string {
  if (typeof value !== "string") {
    return "image must be a data URL string"
  }
  const prefix = DATA_URL_PREFIX_RE.exec(value)
  if (!prefix) {
    return "image must be a data: URL of type image/jpeg, image/png or image/webp"
  }
  if (value.length - prefix[0].length > MAX_ENCODED_IMAGE_CHARS) {
    return `image exceeds ${MAX_IMAGE_BYTES} bytes`
  }
  const match = DATA_URL_RE.exec(value)
  if (!match) {
    return "image must be a data: URL of type image/jpeg, image/png or image/webp"
  }
  const type = match[1] as AllowedImageType
  const bytes = Buffer.from(match[2], "base64")
  if (bytes.length === 0) {
    return "image is empty"
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    return `image exceeds ${MAX_IMAGE_BYTES} bytes`
  }
  if (!matchesMagicBytes(type, bytes)) {
    return `image content is not a valid ${type} file`
  }
  return bytes
}

/** Rating 1-5; a rating of 2 or below raises the poor-review flag. */
export function needsFlag(rating: number): boolean {
  return rating <= 2
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const cleanText = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : ""

/**
 * Review body. Strict: unknown keys (an order_id, a customer_id, a status)
 * are rejected rather than silently ignored, so a client cannot believe it
 * attributed a review to someone.
 */
export function validateReviewBody(body: unknown): Validated<{
  product_id: string
  rating: number
  title: string
  content: string
  images: string[]
}> {
  const allowed = new Set(["product_id", "rating", "title", "content", "images"])
  if (!isPlainObject(body)) return { issues: [{ path: "body", message: "body must be an object" }] }
  const issues: ReviewInputIssue[] = []
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) issues.push({ path: key, message: "unexpected field" })
  }
  const product_id = typeof body.product_id === "string" ? body.product_id.trim() : ""
  if (!product_id || product_id.length > 64) {
    issues.push({ path: "product_id", message: "product_id is required" })
  }
  const rating = body.rating
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    issues.push({ path: "rating", message: "rating must be an integer from 1 to 5" })
  }
  const title = cleanText(body.title, MAX_TITLE_LENGTH)
  if (!title) issues.push({ path: "title", message: "title is required" })
  const content = cleanText(body.content, MAX_CONTENT_LENGTH)
  if (!content) issues.push({ path: "content", message: "content is required" })
  const images = body.images ?? []
  const normalizedImages: string[] = []
  if (!Array.isArray(images)) {
    issues.push({ path: "images", message: "images must be an array" })
  } else if (images.length > MAX_REVIEW_IMAGES) {
    issues.push({ path: "images", message: `at most ${MAX_REVIEW_IMAGES} images` })
  } else {
    for (let index = 0; index < images.length; index++) {
      const entry = Object.prototype.hasOwnProperty.call(images, index) ? images[index] : undefined
      const decoded = decodeImageDataUrl(entry)
      if (typeof decoded === "string") {
        issues.push({ path: `images.${index}`, message: decoded })
      } else {
        normalizedImages.push(entry as string)
      }
    }
  }
  if (issues.length) return { issues }
  return {
    value: {
      product_id,
      rating: rating as number,
      title,
      content,
      images: normalizedImages,
    },
  }
}

export function sanitizeQuestion(value: unknown): { text: string } | string {
  if (typeof value !== "string") return "question is required"
  const text = value.replace(/\s+/g, " ").trim()
  if (text.length < 5) return "question must be at least 5 characters"
  if (text.length > MAX_QUESTION_LENGTH) return `question must be at most ${MAX_QUESTION_LENGTH} characters`
  return { text }
}

export function validateQuestionBody(body: unknown): Validated<{ product_id: string; question: string }> {
  const allowed = new Set(["product_id", "question"])
  if (!isPlainObject(body)) return { issues: [{ path: "body", message: "body must be an object" }] }
  const issues: ReviewInputIssue[] = []
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) issues.push({ path: key, message: "unexpected field" })
  }
  const product_id = typeof body.product_id === "string" ? body.product_id.trim() : ""
  if (!product_id || product_id.length > 64) {
    issues.push({ path: "product_id", message: "product_id is required" })
  }
  const question = sanitizeQuestion(body.question)
  if (typeof question === "string") issues.push({ path: "question", message: question })
  if (issues.length) return { issues }
  return { value: { product_id, question: (question as { text: string }).text } }
}
