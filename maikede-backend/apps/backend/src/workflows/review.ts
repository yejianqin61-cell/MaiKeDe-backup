import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { REVIEW_MODULE } from "../modules/review"
import type ReviewModuleService from "../modules/review/service"
import { decodeImageDataUrl, needsFlag } from "../lib/review-input"

// Container services this workflow resolves, typed narrowly.
type QueryGraph = {
  graph: (input: {
    entity: string
    fields: string[]
    filters: Record<string, unknown>
  }) => Promise<{ data: Array<Record<string, any>> }>
}
type LinkService = {
  create: (data: Record<string, Record<string, unknown>>) => Promise<unknown>
  dismiss: (data: Record<string, Record<string, unknown>>) => Promise<unknown>
}
type FileService = {
  createFiles: (
    data: Array<{ filename: string; mimeType: string; content: string; access: "public" }>
  ) => Promise<Array<{ id: string; url?: string }>>
  deleteFiles: (ids: string[]) => Promise<void>
}

export interface CreateReviewInput {
  // From the authenticated customer only - never from the request body.
  customer_id: string
  product_id: string
  rating: number
  title: string
  content: string
  images: string[]
}

interface StoredImage {
  key: string
  url: string
}

interface CreateReviewRowInput {
  customer_id: string
  product_id: string
  rating: number
  title: string
  content: string
  files: StoredImage[]
}

const checkPurchaseStep = createStep(
  "check-review-purchase",
  async (input: CreateReviewInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as QueryGraph
    const [customer, product, reviews] = await Promise.all([
      query.graph({ entity: "customer", fields: ["id"], filters: { id: input.customer_id } }),
      query.graph({ entity: "product", fields: ["id"], filters: { id: input.product_id } }),
      query.graph({
        entity: "review",
        fields: ["id"],
        filters: { customer: { id: input.customer_id }, product: { id: input.product_id } },
      }),
    ])
    if (!customer.data[0]) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Customer account not found")
    if (!product.data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found")
    if (reviews.data[0]) throw new MedusaError(MedusaError.Types.INVALID_DATA, "You have already reviewed this product")
    // Purchase check: one of this customer's orders must contain an item of
    // this product. The customer is the session's, so a customer id or an
    // order id sent in the body cannot widen it.
    const { data: orders } = await query.graph({
      entity: "order",
      fields: ["id", "items.product_id"],
      filters: { customer_id: input.customer_id },
    })
    const purchased = orders.some(
      (order) =>
        Array.isArray(order.items) &&
        order.items.some((item: { product_id?: string }) => item.product_id === input.product_id)
    )
    if (!purchased) {
      throw new MedusaError(
        MedusaError.Types.FORBIDDEN,
        "Only customers who bought this product can review it"
      )
    }
    return new StepResponse({ purchased: true as const })
  }
)

const storeReviewImagesStep = createStep(
  "store-review-images",
  async (input: { customer_id: string; images: string[] }, { container }) => {
    if (!input.images.length) {
      return new StepResponse<{ files: StoredImage[] }>({ files: [] })
    }
    // Validate every image before storing any, so a rejected one stores nothing.
    const decoded = input.images.map((dataUrl) => {
      const bytes = decodeImageDataUrl(dataUrl)
      if (typeof bytes === "string") {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, bytes)
      }
      const type = /^data:(image\/\w+);base64,/.exec(dataUrl)![1]
      return { bytes, type, ext: type === "image/jpeg" ? "jpg" : type.split("/")[1] }
    })
    const files = container.resolve(Modules.FILE) as FileService
    const uploaded = await files.createFiles(
      decoded.map((image, index) => ({
        filename: `review/${input.customer_id}-${Date.now()}-${index}.${image.ext}`,
        mimeType: image.type,
        content: image.bytes.toString("base64"),
        access: "public" as const,
      }))
    )
    return new StepResponse({ files: uploaded.map((f) => ({ key: f.id, url: f.url ?? "" })) })
  },
  async (data: { files: StoredImage[] } | undefined, { container }) => {
    if (!data?.files.length) return
    const files = container.resolve(Modules.FILE) as FileService
    await files.deleteFiles(data.files.map((file) => file.key))
  }
)

const linkReviewStep = createStep(
  "link-review",
  async (input: { review_id: string; customer_id: string; product_id: string }, { container }) => {
    const link = container.resolve(ContainerRegistrationKeys.LINK) as LinkService
    await link.create({
      [REVIEW_MODULE]: { review_id: input.review_id },
      product: { product_id: input.product_id },
    })
    await link.create({
      [REVIEW_MODULE]: { review_id: input.review_id },
      customer: { customer_id: input.customer_id },
    })
    return new StepResponse({ linked: true as const })
  }
)

const createReviewRowStep = createStep(
  "create-review-row",
  async (input: CreateReviewRowInput, { container }) => {
    const reviews = container.resolve<ReviewModuleService>(REVIEW_MODULE)
    const flagged = needsFlag(input.rating)
    const review = await reviews.createReviews({
      rating: input.rating,
      title: input.title,
      content: input.content,
      images: input.files.map((file) => file.key),
      flagged,
      flag_reason: flagged ? `Low rating (${input.rating})` : null,
      status: flagged ? "flagged" : "published",
    })
    return new StepResponse(
      { id: review.id },
      { id: review.id, customer_id: input.customer_id, product_id: input.product_id }
    )
  },
  async (
    data: { id: string; customer_id: string; product_id: string } | undefined,
    { container }
  ) => {
    if (!data?.id) return
    const link = container.resolve(ContainerRegistrationKeys.LINK) as LinkService
    // The row may never have been linked (link step failed first), so the
    // dismiss calls tolerate "no link" and only the row delete matters.
    await link
      .dismiss({
        [REVIEW_MODULE]: { review_id: data.id },
        product: { product_id: data.product_id },
      })
      .catch(() => undefined)
    await link
      .dismiss({
        [REVIEW_MODULE]: { review_id: data.id },
        customer: { customer_id: data.customer_id },
      })
      .catch(() => undefined)
    const reviews = container.resolve<ReviewModuleService>(REVIEW_MODULE)
    await reviews.deleteReviews(data.id)
  }
)

export const createReviewWorkflow = createWorkflow(
  "create-review",
  (input: CreateReviewInput) => {
    const purchase = checkPurchaseStep(input)
    const stored = storeReviewImagesStep(
      transform({ input, purchase }, (data) => {
        // transform is called only after the purchase check passed; the
        // branch keeps a non-purchaser's images from being stored if it runs.
        if (!data.purchase.purchased) {
          return { customer_id: data.input.customer_id, images: [] }
        }
        return { customer_id: data.input.customer_id, images: data.input.images }
      })
    )
    const review = createReviewRowStep(
      transform({ input, stored }, (data) => {
        const value = data.stored as { files?: StoredImage[] }
        return {
          customer_id: data.input.customer_id,
          product_id: data.input.product_id,
          rating: data.input.rating,
          title: data.input.title,
          content: data.input.content,
          files: value.files ?? [],
        }
      })
    )
    const linked = linkReviewStep(
      transform({ input, review }, (data) => ({
        review_id: (data.review as { id?: string }).id ?? "",
        customer_id: data.input.customer_id,
        product_id: data.input.product_id,
      }))
    )
    return new WorkflowResponse(
      transform({ review, linked }, (data) => ({ review: { id: (data.review as { id: string }).id } }))
    )
  }
)
