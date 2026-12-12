import { createHmac, timingSafeEqual } from "node:crypto"

export const PUBLIC_STATUSES = ["published", "flagged"]
export const mediaTokenPattern = /^rv1\.(\d{13})\.([a-f0-9]{64})$/

const LINK_TTL_MS = 5 * 60 * 1000

type MediaScope = { productId: string; reviewId: string; index: number; key: string }

function signingSecret(): string | undefined {
  const secret = process.env.REVIEW_IMAGE_SECRET
  if (!secret?.trim()) return undefined
  const size = Buffer.byteLength(secret, "utf8")
  return size >= 32 && size <= 4096 ? secret : undefined
}

function mediaDigest(secret: string, scope: MediaScope, expiresAt: number): Buffer {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["review-media/v1", scope.productId, scope.reviewId, scope.index, scope.key, expiresAt]))
    .digest()
}

export function mintReviewMediaToken(scope: MediaScope, now = Date.now()): string | undefined {
  const secret = signingSecret()
  if (!secret) return undefined
  const expiresAt = now + LINK_TTL_MS
  return `rv1.${expiresAt}.${mediaDigest(secret, scope, expiresAt).toString("hex")}`
}

export function verifyReviewMediaToken(scope: MediaScope, token: string, now = Date.now()): boolean {
  const match = mediaTokenPattern.exec(token)
  const secret = signingSecret()
  if (!match || !secret) return false
  const expiresAt = Number(match[1])
  if (expiresAt <= now || expiresAt > now + LINK_TTL_MS) return false
  return timingSafeEqual(mediaDigest(secret, scope, expiresAt), Buffer.from(match[2], "hex"))
}

export function reviewMediaType(key: unknown): "image/jpeg" | "image/png" | "image/webp" | undefined {
  if (typeof key !== "string" || key.length > 1024 || /[\u0000-\u001f\u007f]/.test(key)) return undefined
  switch (/\.(jpg|jpeg|png|webp)$/i.exec(key)?.[1].toLowerCase()) {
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
