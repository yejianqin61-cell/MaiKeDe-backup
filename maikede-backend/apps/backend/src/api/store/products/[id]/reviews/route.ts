import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { validateReviewBody } from "../../../../../lib/review-input"
import { requestCustomerId } from "../../../../auth/customer-author"
import { createReviewWorkflow } from "../../../../../workflows/review"
import { listPublicReviews, parseListQuery } from "../../../../../lib/review-store"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  res.json(await listPublicReviews(req, req.params.id, parseListQuery(req)))
}

// Signed-in customers only (middleware: authenticate + requireOwnCustomer).
// The author is the session's customer; a product_id in the path and a
// different one in the body is refused rather than chosen.
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const parsed = validateReviewBody(req.body)
  if ("issues" in parsed) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid review details")
  }
  if (parsed.value.product_id !== req.params.id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "product_id does not match the URL")
  }
  const { result } = await createReviewWorkflow(req.scope).run({
    input: {
      ...parsed.value,
      product_id: req.params.id,
      customer_id: requestCustomerId(req),
    },
  })
  const review = result as unknown as { review?: { id: string } }
  res.status(201).json({ review: review?.review ?? null })
}
