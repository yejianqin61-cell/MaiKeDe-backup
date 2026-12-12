import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  matchesMagicBytes,
  MAX_IMAGE_BYTES,
  MAX_REVIEW_IMAGES,
  type AllowedImageType,
} from "../../../../../../../../lib/review-input"
import { mediaTokenPattern, PUBLIC_STATUSES, reviewMediaType, verifyReviewMediaToken } from "../../../../../../../../lib/review-public"
import { REVIEW_MODULE } from "../../../../../../../../modules/review"
import type ReviewModuleService from "../../../../../../../../modules/review/service"

function mediaUnavailable(): MedusaError {
  return new MedusaError(MedusaError.Types.NOT_FOUND, "Review image not found")
}

function chunkToBuffer(value: unknown): Buffer | undefined {
  if (Buffer.isBuffer(value)) return value
  if (value instanceof Uint8Array) return Buffer.from(value)
  return undefined
}

async function readImage(stream: Readable, expectedType: AllowedImageType): Promise<Buffer> {
  const buffers: Buffer[] = []
  let totalBytes = 0
  try {
    for await (const raw of stream) {
      const buf = chunkToBuffer(raw)
      if (!buf || buf.length === 0) throw mediaUnavailable()
      totalBytes += buf.length
      if (totalBytes > MAX_IMAGE_BYTES) throw mediaUnavailable()
      buffers.push(buf)
    }
    if (totalBytes === 0) throw mediaUnavailable()
    const imageBytes = buffers.length === 1 ? buffers[0] : Buffer.concat(buffers, totalBytes)
    if (!matchesMagicBytes(expectedType, imageBytes)) throw mediaUnavailable()
    return imageBytes
  } catch {
    throw mediaUnavailable()
  } finally {
    stream.destroy()
  }
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox")
  const { id: productId, review_id: reviewId, index: ordinal } = req.params
  const { token } = req.query
  if (!/^prod_[A-Za-z0-9_-]{1,64}$/.test(productId) || !/^rev_[A-Za-z0-9_-]{1,64}$/.test(reviewId) ||
    !/^[0-9]$/.test(ordinal) || typeof token !== "string" || !mediaTokenPattern.test(token)) throw mediaUnavailable()
  const index = Number(ordinal)
  if (index >= MAX_REVIEW_IMAGES) throw mediaUnavailable()

  const service = req.scope.resolve<ReviewModuleService>(REVIEW_MODULE)
  const [review] = await service.listReviews({ id: reviewId, product_id: productId }, { select: ["status", "images"], take: 1 })
  const key = review?.images?.[index]
  const contentType = reviewMediaType(key)
  if (!review || !PUBLIC_STATUSES.includes(review.status) || typeof key !== "string" || !contentType ||
    !verifyReviewMediaToken({ productId, reviewId, index, key }, token)) throw mediaUnavailable()

  const files = req.scope.resolve(Modules.FILE)
  let stream: Readable
  try {
    stream = await files.getDownloadStream(key)
  } catch {
    throw mediaUnavailable()
  }
  const imageBytes = await readImage(stream, contentType)
  res.setHeader("Content-Type", contentType)
  try {
    await pipeline(Readable.from([imageBytes]), res)
  } catch {
    res.destroy()
  }
}
