export type StoreLocale = "en" | "zh"

type ProductLike = {
  id?: string
  title?: string | null
  subtitle?: string | null
  description?: string | null
  handle?: string | null
  metadata?: Record<string, unknown> | null
}

const PRODUCT_ID_RE = /^prod_[A-Za-z0-9_-]{1,64}$/
const REVIEW_ID_RE = /^rev_[A-Za-z0-9_-]{1,64}$/
const MEDIA_TOKEN_RE = /^rv1\.(\d{13})\.([a-f0-9]{64})$/
const UNSAFE_HREF_CHAR_RE = /[\s\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\\]/

export function localizedProductTitle(product: ProductLike, locale: StoreLocale): string {
  const key = locale === "zh" ? "title_zh" : "title_en"
  const candidate = product.metadata?.[key]
  if (typeof candidate === "string" && candidate.trim()) {
    return candidate.trim()
  }
  return product.title ?? ""
}

export function localizedProductDescription(
  product: ProductLike,
  locale: StoreLocale
): string | null {
  const key = locale === "zh" ? "description_zh" : "description_en"
  const candidate = product.metadata?.[key]
  if (typeof candidate === "string" && candidate.trim()) {
    return candidate.trim()
  }
  return product.description ?? null
}

export function normalizeStorePageNumber(rawPage: unknown): number {
  if (typeof rawPage === "number") {
    return Number.isSafeInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  }
  if (typeof rawPage !== "string") return 1
  const trimmed = rawPage.trim()
  if (!/^[1-9]\d{0,5}$/.test(trimmed)) return 1
  return Number(trimmed)
}

export function normalizeSearchQuery(raw: unknown): string {
  if (typeof raw !== "string") return ""
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120)
}

export function filterProductsByQuery<T extends ProductLike>(
  products: ReadonlyArray<T>,
  rawQuery: unknown
): T[] {
  const normalized = normalizeSearchQuery(rawQuery).toLowerCase()
  if (!normalized) return [...products]
  const terms = normalized.split(" ").filter(Boolean)
  return products.filter((product) => {
    const metadata = product.metadata ?? {}
    const fields = [
      product.title,
      product.subtitle,
      product.description,
      product.handle,
      typeof metadata.title_en === "string" ? metadata.title_en : "",
      typeof metadata.title_zh === "string" ? metadata.title_zh : "",
      typeof metadata.description_en === "string" ? metadata.description_en : "",
      typeof metadata.description_zh === "string" ? metadata.description_zh : "",
    ]
      .filter((part): part is string => typeof part === "string" && part.length > 0)
      .join(" ")
      .toLowerCase()
    return terms.every((term) => fields.includes(term))
  })
}

export function buildReviewMediaProxyPath(
  productId: unknown,
  reviewId: unknown,
  index: unknown,
  token: unknown
): string | null {
  if (typeof productId !== "string" || !PRODUCT_ID_RE.test(productId)) return null
  if (typeof reviewId !== "string" || !REVIEW_ID_RE.test(reviewId)) return null
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > 2) return null
  if (typeof token !== "string" || !MEDIA_TOKEN_RE.test(token)) return null
  return `/api/review-media/${productId}/${reviewId}/${index}?token=${encodeURIComponent(token)}`
}

export function safeStorefrontHref(rawUrl: unknown, fallback = "/store", maxLength = 512): string {
  if (typeof rawUrl !== "string") return fallback
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.length > maxLength || UNSAFE_HREF_CHAR_RE.test(trimmed)) return fallback
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//")) return fallback
    const pathPart = trimmed.split(/[?#]/)[0]
    return /(?:^|\/)\.\.(?:\/|$)/.test(pathPart) ? fallback : trimmed
  }
  try {
    const parsed = new URL(trimmed)
    if (
      parsed.protocol === "https:" &&
      Boolean(parsed.hostname) &&
      !parsed.hostname.endsWith(".") &&
      !parsed.username &&
      !parsed.password
    ) {
      return trimmed
    }
  } catch {
    return fallback
  }
  return fallback
}
