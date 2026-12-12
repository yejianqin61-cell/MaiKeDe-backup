import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { REVIEW_MODULE } from "../modules/review"
import type ReviewModuleService from "../modules/review/service"
import { sanitizeQuestion } from "../lib/review-input"

type QueryGraph = {
  graph: (input: {
    entity: string
    fields: string[]
    filters: Record<string, unknown>
  }) => Promise<{ data: Array<Record<string, any>> }>
}
type LinkService = {
  create: (data: Record<string, Record<string, unknown>>) => Promise<unknown>
}

export interface CreateQuestionInput {
  // The customer module id when signed in, null for a guest question. The
  // route decides this from the session, never from the request body.
  asker_id: string | null
  product_id: string
  question: string
}

const createQuestionStep = createStep(
  "create-product-question",
  async (input: CreateQuestionInput, { container }) => {
    const question = sanitizeQuestion(input.question)
    if (typeof question === "string") {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, question)
    }
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as QueryGraph
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id"],
      filters: { id: input.product_id },
    })
    if (!products[0]) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found")
    }

    const service = container.resolve<ReviewModuleService>(REVIEW_MODULE)
    const row = await service.createProductQuestions({
      asker_id: input.asker_id,
      question: question.text,
      answer: null,
      answered_at: null,
      status: "pending",
    })

    // The question is only readable through its product link, so the row is
    // deleted again if the link cannot be written.
    const link = container.resolve(ContainerRegistrationKeys.LINK) as LinkService
    try {
      await link.create({
        [REVIEW_MODULE]: { product_question_id: row.id },
        product: { product_id: input.product_id },
      })
    } catch (error) {
      await service.deleteProductQuestions(row.id)
      throw error
    }
    return new StepResponse({ id: row.id })
  },
  async (data: { id: string } | undefined, { container }) => {
    if (!data?.id) return
    const service = container.resolve<ReviewModuleService>(REVIEW_MODULE)
    await service.deleteProductQuestions(data.id)
  }
)

export const createQuestionWorkflow = createWorkflow("create-product-question", (input: CreateQuestionInput) =>
  new WorkflowResponse(createQuestionStep(input))
)
