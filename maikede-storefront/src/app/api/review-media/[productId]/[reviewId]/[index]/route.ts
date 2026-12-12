import { NextRequest } from "next/server"

const PRODUCT_ID_RE = /^prod_[A-Za-z0-9_-]{1,64}$/
const REVIEW_ID_RE = /^rev_[A-Za-z0-9_-]{1,64}$/
const INDEX_RE = /^[0-2]$/
const TOKEN_RE = /^rv1\.(\d{13})\.([a-f0-9]{64})$/
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"])
const MAX_MEDIA_BYTES = 5 * 1024 * 1024
const UPSTREAM_TIMEOUT_MS = 10_000
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function notFoundResponse() {
  return new Response(null, {
    status: 404,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

function buildUpstreamMediaUrl(
  rawBase: string | undefined,
  productId: string,
  reviewId: string,
  index: string,
  token: string
): string | null {
  const candidate = (rawBase || "http://localhost:9000").trim()
  if (!candidate || /[\u0000-\u001f\u007f\\]/.test(candidate) || /(?:^|\/)\.\.(?:\/|$|[?#])/.test(candidate)) {
    return null
  }
  try {
    const parsed = new URL(candidate)
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !parsed.hostname ||
      Boolean(parsed.username) ||
      Boolean(parsed.password) ||
      Boolean(parsed.search) ||
      Boolean(parsed.hash)
    ) {
      return null
    }
    const basePath = parsed.pathname.replace(/\/+$/, "")
    if (/(?:^|\/)\.\.(?:\/|$)/.test(basePath)) return null
    parsed.pathname = `${basePath}/store/products/${productId}/reviews/${reviewId}/media/${index}`
    parsed.search = `?token=${encodeURIComponent(token)}`
    return parsed.toString()
  } catch {
    return null
  }
}

function matchesMediaMagicBytes(mimeType: string, bytes: Uint8Array): boolean {
  if (mimeType === "image/jpeg") {
    return bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }
  if (mimeType === "image/png") {
    return (
      bytes.byteLength >= 8 &&
      PNG_SIGNATURE.every((expected, idx) => bytes[idx] === expected)
    )
  }
  if (mimeType === "image/webp") {
    return (
      bytes.byteLength >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    )
  }
  return false
}

async function readBoundedStream(response: Response): Promise<Uint8Array | null> {
  const rawLength = response.headers.get("content-length")
  if (rawLength !== null) {
    const match = /^[ \t]*(0|[1-9]\d*)[ \t]*$/.exec(rawLength)
    if (!match) return null
    const declared = Number(match[1])
    if (!Number.isSafeInteger(declared) || declared <= 0 || declared > MAX_MEDIA_BYTES) {
      return null
    }
  }
  if (!response.body) return null
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!(value instanceof Uint8Array) || value.byteLength === 0) {
        await reader.cancel().catch(() => undefined)
        return null
      }
      totalBytes += value.byteLength
      if (totalBytes > MAX_MEDIA_BYTES) {
        await reader.cancel().catch(() => undefined)
        return null
      }
      chunks.push(value)
    }
    if (totalBytes === 0) return null
    if (chunks.length === 1) return chunks[0]
    const merged = new Uint8Array(totalBytes)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    return merged
  } catch {
    await reader.cancel().catch(() => undefined)
    return null
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ productId: string; reviewId: string; index: string }> }
) {
  const { productId, reviewId, index } = await context.params
  const tokens = request.nextUrl.searchParams.getAll("token")
  const token = tokens.length === 1 ? tokens[0] : ""
  if (
    !PRODUCT_ID_RE.test(productId) ||
    !REVIEW_ID_RE.test(reviewId) ||
    !INDEX_RE.test(index) ||
    !TOKEN_RE.test(token)
  ) {
    return notFoundResponse()
  }

  const upstreamUrl = buildUpstreamMediaUrl(
    process.env.MEDUSA_BACKEND_URL,
    productId,
    reviewId,
    index,
    token
  )
  if (!upstreamUrl) {
    return notFoundResponse()
  }
  const publishableKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)

  try {
    const upstream = await fetch(upstreamUrl, {
      method: "GET",
      headers: publishableKey ? { "x-publishable-api-key": publishableKey } : {},
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    })
    if (upstream.status !== 200) {
      await upstream.body?.cancel().catch(() => undefined)
      return notFoundResponse()
    }
    const rawType = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase()
    if (!ALLOWED_TYPES.has(rawType)) {
      await upstream.body?.cancel().catch(() => undefined)
      return notFoundResponse()
    }
    const bytes = await readBoundedStream(upstream)
    if (!bytes || !matchesMediaMagicBytes(rawType, bytes)) {
      return notFoundResponse()
    }
    return new Response(bytes.slice().buffer, {
      status: 200,
      headers: {
        "Content-Type": rawType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    })
  } catch {
    return notFoundResponse()
  } finally {
    clearTimeout(timer)
  }
}
