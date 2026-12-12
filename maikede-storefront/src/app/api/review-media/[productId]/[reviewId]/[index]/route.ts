import { NextRequest } from "next/server"

const PRODUCT_ID_RE = /^prod_[A-Za-z0-9_-]{1,64}$/
const REVIEW_ID_RE = /^rev_[A-Za-z0-9_-]{1,64}$/
const INDEX_RE = /^[0-2]$/
const TOKEN_RE = /^rv1\.(\d{13})\.([a-f0-9]{64})$/
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"])
const MAX_MEDIA_BYTES = 5 * 1024 * 1024

function notFoundResponse() {
  return new Response(null, {
    status: 404,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ productId: string; reviewId: string; index: string }> }
) {
  const { productId, reviewId, index } = await context.params
  const token = request.nextUrl.searchParams.get("token") ?? ""
  if (
    !PRODUCT_ID_RE.test(productId) ||
    !REVIEW_ID_RE.test(reviewId) ||
    !INDEX_RE.test(index) ||
    !TOKEN_RE.test(token)
  ) {
    return notFoundResponse()
  }

  const backendBase = (process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")
  const publishableKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""
  const upstreamUrl = `${backendBase}/store/products/${productId}/reviews/${reviewId}/media/${index}?token=${encodeURIComponent(token)}`

  try {
    const upstream = await fetch(upstreamUrl, {
      method: "GET",
      headers: publishableKey ? { "x-publishable-api-key": publishableKey } : {},
      cache: "no-store",
      redirect: "error",
    })
    if (upstream.status !== 200) {
      return notFoundResponse()
    }
    const rawType = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase()
    if (!ALLOWED_TYPES.has(rawType)) {
      return notFoundResponse()
    }
    const bytes = await upstream.arrayBuffer()
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_MEDIA_BYTES) {
      return notFoundResponse()
    }
    return new Response(bytes, {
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
  }
}
