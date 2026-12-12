import { randomUUID } from "node:crypto"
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
import { decodeImageDataUrl, MAX_REVIEW_IMAGES, needsFlag } from "../lib/review-input"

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
    data: Array<{ filename: string; mimeType: string; content: string; access: "private" }>
  ) => Promise<Array<{ id: string }>>
  deleteFiles: (ids: string[]) => Promise<void>
}

export interface CreateReviewInput {
  customer_id: string
  product_id: string
  rating: number
  title: string
  content: string
  images: string[]
}

export interface StoredImage {
  key: string
}

interface DecodedImage {
  bytes: Buffer
  type: string
  ext: string
}

export function decodeReviewImages(images: string[]): DecodedImage[] {
  if (!Array.isArray(images)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "images must be an array")
  }
  if (images.length > MAX_REVIEW_IMAGES) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `at most ${MAX_REVIEW_IMAGES} images`)
  }
  const decoded: DecodedImage[] = []
  for (let index = 0; index < images.length; index++) {
    const dataUrl = Object.prototype.hasOwnProperty.call(images, index) ? images[index] : undefined
    const bytes = decodeImageDataUrl(dataUrl)
    if (typeof dataUrl !== "string" || typeof bytes === "string") {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, typeof bytes === "string" ? bytes : "image must be a data URL string")
    }
    const type = /^data:(image\/\w+);base64,/.exec(dataUrl)![1]
    decoded.push({ bytes, type, ext: type === "image/jpeg" ? "jpg" : type.split("/")[1] })
  }
  return decoded
}

export async function runBoundedReviewCreation(
  container: { resolve: (key: any) => any },
  input: CreateReviewInput
): Promise<{ review: { id: string } }> {
  const decoded = decodeReviewImages(input.images)
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as QueryGraph
  const [customer, product] = await Promise.all([
    query.graph({ entity: "customer", fields: ["id"], filters: { id: input.customer_id } }),
    query.graph({ entity: "product", fields: ["id"], filters: { id: input.product_id } }),
  ])
  if (!customer.data[0]) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Customer account not found")
  if (!product.data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found")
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

  const reviews = container.resolve(REVIEW_MODULE) as ReviewModuleService
  const link = container.resolve(ContainerRegistrationKeys.LINK) as LinkService
  const files = decoded.length ? (container.resolve(Modules.FILE) as FileService) : undefined
  const flagged = needsFlag(input.rating)
  const reserved = await reviews.createUniqueReview({
    customer_id: input.customer_id,
    product_id: input.product_id,
    rating: input.rating,
    title: input.title,
    content: input.content,
    images: [],
    flagged,
    flag_reason: flagged ? `Low rating (${input.rating})` : null,
    status: "pending",
  })

  const uploadedKeys: string[] = []
  let productLinked = false
  let customerLinked = false

  try {
    if (files) {
      for (const image of decoded) {
        const created = await files.createFiles([
          {
            filename: `review-${randomUUID()}.${image.ext}`,
            mimeType: image.type,
            content: image.bytes.toString("base64"),
            access: "private",
          },
        ])
        const key = created?.[0]?.id
        if (typeof key !== "string" || !key) {
          throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "File service did not return a storage key")
        }
        uploadedKeys.push(key)
      }
    }

    await link.create({
      [REVIEW_MODULE]: { review_id: reserved.id },
      product: { product_id: input.product_id },
    })
    productLinked = true

    await link.create({
      [REVIEW_MODULE]: { review_id: reserved.id },
      customer: { customer_id: input.customer_id },
    })
    customerLinked = true

    await reviews.publishReservedReview(reserved.id, {
      images: uploadedKeys,
      status: flagged ? "flagged" : "published",
    })

    return { review: { id: reserved.id } }
  } catch (error) {
    if (customerLinked) {
      await link
        .dismiss({
          [REVIEW_MODULE]: { review_id: reserved.id },
          customer: { customer_id: input.customer_id },
        })
        .catch(() => undefined)
    }
    if (productLinked) {
      await link
        .dismiss({
          [REVIEW_MODULE]: { review_id: reserved.id },
          product: { product_id: input.product_id },
        })
        .catch(() => undefined)
    }
    if (files && uploadedKeys.length) {
      await files.deleteFiles([...uploadedKeys]).catch(() => undefined)
    }
    await reviews.deletePendingReview(reserved.id).catch(() => undefined)
    throw error
  }
}

const executeBoundedReviewStep = createStep(
  "execute-bounded-review",
  async (input: CreateReviewInput, { container }) => {
    const result = await runBoundedReviewCreation(container, input)
    return new StepResponse(result)
  }
)

export const createReviewWorkflow = createWorkflow(
  "create-review",
  (input: CreateReviewInput) => {
    const created = executeBoundedReviewStep(input)
    return new WorkflowResponse(
      transform({ created }, (data) => ({
        review: { id: (data.created as { review: { id: string } }).review.id },
      }))
    )
  }
)
