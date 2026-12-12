import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaRequest } from "@medusajs/framework/http"
import { MAX_REVIEW_IMAGES } from "./review-input"
import { PUBLIC_STATUSES, mintReviewMediaToken, reviewMediaType } from "./review-public"

type QueryGraph = {
  graph: (input: {
    entity: string
    fields: string[]
    filters: Record<string, unknown>
  }) => Promise<{ data: Array<Record<string, any>> }>
}

// A review's product and customer are link relations (src/links), not columns
// on the review row. Filtering on `product_id` fails outright, so the product
// filter is applied to the related id, and empty results are a normal answer.
export function reviewsOfProduct(
  req: MedusaRequest,
  productId: string,
  fields: string[]
): Promise<{ data: Array<Record<string, any>> }> {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as QueryGraph
  return query.graph({
    entity: "review",
    fields,
    filters: { product: { id: productId }, status: PUBLIC_STATUSES },
  })
}

export function questionsOfProduct(
  req: MedusaRequest,
  productId: string
): Promise<{ data: Array<Record<string, any>> }> {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as QueryGraph
  return query.graph({
    entity: "product_question",
    fields: ["id", "question", "answer", "answered_at", "created_at", "product.id"],
    filters: { product: { id: productId }, status: "published" },
  })
}

export const REVIEW_PUBLIC_FIELDS = [
  "id",
  "rating",
  "title",
  "content",
  "flagged",
  "status",
  "images",
  "created_at",
  "product.id",
]

export const REVIEW_LIST_DEFAULT_LIMIT = 10
export const REVIEW_LIST_MAX_LIMIT = 50

export function toPublicReview(review: Record<string, any>) {
  const productId = review.product?.id ?? review.product_id ?? null
  const reviewId = typeof review.id === "string" ? review.id : ""
  const images: unknown[] = Array.isArray(review.images) ? review.images.slice(0, MAX_REVIEW_IMAGES) : []
  const media = typeof productId === "string" && productId.length > 0 && reviewId.length > 0
    ? images.flatMap((key, index) => {
        if (typeof key !== "string" || !reviewMediaType(key)) return []
        const token = mintReviewMediaToken({ productId, reviewId, index, key })
        return token ? [{ index, token }] : []
      })
    : []
  return {
    id: review.id,
    product_id: productId,
    rating: review.rating,
    title: review.title,
    content: review.content,
    flagged: Boolean(review.flagged),
    author_name: "Verified buyer",
    image_count: images.filter(reviewMediaType).length,
    media,
    created_at: review.created_at,
  }
}

export function parseListQuery(req: MedusaRequest) {
  const limitRaw = Number(req.query?.limit ?? REVIEW_LIST_DEFAULT_LIMIT)
  const offsetRaw = Number(req.query?.offset ?? 0)
  const limit =
    Number.isInteger(limitRaw) && limitRaw > 0
      ? Math.min(limitRaw, REVIEW_LIST_MAX_LIMIT)
      : REVIEW_LIST_DEFAULT_LIMIT
  const offset = Number.isInteger(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0
  return { limit, offset }
}

/** Reviews of one product that are public, newest first, with an average. */
export async function listPublicReviews(
  req: MedusaRequest,
  productId: string,
  { limit, offset }: { limit: number; offset: number }
) {
  const { data } = await reviewsOfProduct(req, productId, REVIEW_PUBLIC_FIELDS)
  const sorted = [...data].sort(
    (a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()
  )
  const page = sorted.slice(offset, offset + limit)
  const average =
    sorted.length > 0
      ? Math.round((sorted.reduce((sum, review) => sum + Number(review.rating ?? 0), 0) / sorted.length) * 10) / 10
      : null
  return {
    reviews: page.map(toPublicReview),
    count: sorted.length,
    limit,
    offset,
    average_rating: average,
    flagged_count: sorted.filter((review) => review.flagged).length,
  }
}

/** Public Q&A shape: the asker is never named, only whether they had bought. */
export function toPublicQuestion(question: Record<string, any>, purchasedProductIds: Set<string>) {
  const productId = question.product?.id ?? question.product_id ?? null
  return {
    id: question.id,
    product_id: productId,
    question: question.question,
    answer: question.answer ?? null,
    answered_at: question.answered_at ?? null,
    verified_purchase: Boolean(question.asker_id) && productId !== null && purchasedProductIds.has(productId),
    created_at: question.created_at,
  }
}
