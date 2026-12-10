import type { EntityManager } from "@medusajs/framework/mikro-orm/postgresql"
import type { Context } from "@medusajs/framework/types"
import { generateEntityId, InjectTransactionManager, MedusaContext, MedusaError, MedusaService } from "@medusajs/framework/utils"
import ProductQuestion from "./models/product-question"
import Review from "./models/review"

type CreateUniqueReview = {
  customer_id: string
  product_id: string
  rating: number
  title: string
  content: string
  images: string[]
  flagged: boolean
  flag_reason: string | null
  status: "pending" | "published" | "flagged"
}

class ReviewModuleService extends MedusaService({ Review, ProductQuestion }) {
  async createUniqueReview(input: CreateUniqueReview): Promise<{ id: string }> {
    return this.createUniqueReview_(input)
  }

  @InjectTransactionManager()
  protected async createUniqueReview_(input: CreateUniqueReview, @MedusaContext() context: Context<EntityManager> = {}): Promise<{ id: string }> {
    const trx = context.transactionManager?.getTransactionContext()
    if (!trx) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Review creation requires a PostgreSQL transaction")
    const [review]: { id: string }[] = await trx("review")
      .insert({ ...input, id: generateEntityId(undefined, "rev") })
      .onConflict(["customer_id", "product_id"]).ignore().returning("id")
    if (!review) throw new MedusaError(MedusaError.Types.CONFLICT, "You have already reviewed this product")
    return review
  }
}

export default ReviewModuleService
