import { createHmac, timingSafeEqual } from "node:crypto"
import { MAX_REVIEW_IMAGES, type AllowedImageType } from "./review-input"

export const PUBLIC_STATUSES = ["published", "flagged"]
export const mediaTokenPattern = /^rv1\.(\d{13})\.([a-f0-9]{64})$/

const LINK_TTL_MS = 5 * 60 * 1000
const PRODUCT_ID_RE = /^prod_[A-Za-z0-9_-]{1,64}$/
const REVIEW_ID_RE = /^rev_[A-Za-z0-9_-]{1,64}$/
const MIN_TOKEN_EXPIRY_MS = 1_000_000_000_000
const MAX_TOKEN_EXPIRY_MS = 9_999_999_999_999

type MediaScope = { productId: string; reviewId: string; index: number; key: string }

function signingSecret(): string | undefined {
  const secret = process.env.REVIEW_IMAGE_SECRET
  if (typeof secret !== "string") return undefined
  const trimmedSize = Buffer.byteLength(secret.trim(), "utf8")
  const size = Buffer.byteLength(secret, "utf8")
  return trimmedSize >= 32 && size <= 4096 ? secret : undefined
}

function validMediaScope(scope: MediaScope): boolean {
  return (
    Boolean(scope) &&
    typeof scope.productId === "string" &&
    PRODUCT_ID_RE.test(scope.productId) &&
    typeof scope.reviewId === "string" &&
    REVIEW_ID_RE.test(scope.reviewId) &&
    typeof scope.index === "number" &&
    Number.isInteger(scope.index) &&
    scope.index >= 0 &&
    scope.index < MAX_REVIEW_IMAGES &&
    typeof scope.key === "string" &&
    Boolean(reviewMediaType(scope.key))
  )
}

function mediaDigest(secret: string, scope: MediaScope, expiresAt: number): Buffer {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["review-media/v1", scope.productId, scope.reviewId, scope.index, scope.key, expiresAt]))
    .digest()
}

export function mintReviewMediaToken(scope: MediaScope, now = Date.now()): string | undefined {
  const secret = signingSecret()
  if (!secret || !validMediaScope(scope) || !Number.isSafeInteger(now)) return undefined
  const expiresAt = now + LINK_TTL_MS
  if (!Number.isSafeInteger(expiresAt) || expiresAt < MIN_TOKEN_EXPIRY_MS || expiresAt > MAX_TOKEN_EXPIRY_MS) {
    return undefined
  }
  return `rv1.${expiresAt}.${mediaDigest(secret, scope, expiresAt).toString("hex")}`
}

export function verifyReviewMediaToken(scope: MediaScope, token: string, now = Date.now()): boolean {
  if (typeof token !== "string" || !Number.isSafeInteger(now) || !validMediaScope(scope)) return false
  const match = mediaTokenPattern.exec(token)
  const secret = signingSecret()
  if (!match || !secret) return false
  const expiresAt = Number(match[1])
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + LINK_TTL_MS) return false
  return timingSafeEqual(mediaDigest(secret, scope, expiresAt), Buffer.from(match[2], "hex"))
}

export function reviewMediaType(key: unknown): AllowedImageType | undefined {
  if (typeof key !== "string" || key.length === 0 || key.length > 1024) return undefined
  if (key !== key.trim() || /[\u0000-\u001f\u007f\\:?#]/.test(key)) return undefined
  if (key.startsWith("/") || key.endsWith("/")) return undefined
  const segments = key.split("/")
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return undefined
  const filename = segments[segments.length - 1]
  if (filename.startsWith(".") || filename.includes("..")) return undefined
  switch (/^.+\.(jpg|jpeg|png|webp)$/i.exec(filename)?.[1].toLowerCase()) {
    case "jpg":
    case "jpeg": return "image/jpeg"
    case "png": return "image/png"
    case "webp": return "image/webp"
  }
}

/** A small in-memory per-key counter; bounds accidental guest-question floods. */
export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>()
  return function allow(key: string, now = Date.now()): boolean {
    const entry = hits.get(key)
    if (!entry || entry.resetAt <= now) {
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k)
      }
      hits.set(key, { count: 1, resetAt: now + windowMs })
      return true
    }
    entry.count += 1
    return entry.count <= limit
  }
}
