import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { REVIEW_MODULE } from "../../../modules/review"
import type ReviewModuleService from "../../../modules/review/service"
import { questionQueue } from "./contract"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const options = questionQueue.safeParse(req.query)
  if (!options.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid question queue filters")
  const { limit, offset, status } = options.data
  const service = req.scope.resolve<ReviewModuleService>(REVIEW_MODULE)
  const [rows, count] = await service.listAndCountProductQuestions({ status }, {
    select: ["id", "question", "answer", "status", "answered_at", "created_at"],
    take: limit, skip: offset, order: { created_at: "ASC", id: "ASC" },
  })
  const ids = rows.map(({ id }) => id)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = ids.length ? await query.graph({
    entity: "product_question", fields: ["id", "product.id"], filters: { id: ids },
  }) : { data: [] }
  const linked: ReadonlyArray<{ id: string; product?: { id: string } | null }> = data
  const products = new Map(linked.map((row) => [row.id, row.product?.id ?? null] as const))
  const questions = rows.map(({ id, question, answer, status, answered_at, created_at }) => ({
    id, product_id: products.get(id) ?? null, question, answer, status, answered_at, created_at,
  }))
  res.setHeader("Cache-Control", "no-store")
  res.json({ questions, count, limit, offset })
}
