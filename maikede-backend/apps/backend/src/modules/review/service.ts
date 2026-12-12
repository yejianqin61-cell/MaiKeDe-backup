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

type QuestionModeration = { action: "publish"; answer: string } | { action: "hide" }

class ReviewModuleService extends MedusaService({ Review, ProductQuestion }) {
  async moderateQuestion(id: string, action: QuestionModeration): Promise<{ id: string; status: "published" | "hidden" }> {
    return this.moderateQuestion_(id, action)
  }

  @InjectTransactionManager()
  protected async moderateQuestion_(id: string, action: QuestionModeration, @MedusaContext() context: Context<EntityManager> = {}): Promise<{ id: string; status: "published" | "hidden" }> {
    const trx = context.transactionManager?.getTransactionContext()
    if (!trx) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Question moderation requires a PostgreSQL transaction")
    const active = () => trx("product_question").where({ id }).whereNull("deleted_at")
    const eligible = active().whereIn("status", ["pending", "published"])
    if (action.action === "publish") eligible.whereNull("answer")
    const [saved]: { id: string; status: "published" | "hidden" }[] = await eligible.update(action.action === "publish"
      ? { status: "published", answer: action.answer, answered_at: trx.fn.now(), updated_at: trx.fn.now() }
      : { status: "hidden", updated_at: trx.fn.now() }).returning(["id", "status"])
    if (saved) return saved
    if (!await active().first("id")) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Question not found")
    throw new MedusaError(MedusaError.Types.CONFLICT, "Question is no longer eligible for this action")
  }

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

  async publishReservedReview(
    id: string,
    input: { images: string[]; status: "published" | "flagged" }
  ): Promise<{ id: string }> {
    return this.publishReservedReview_(id, input)
  }

  @InjectTransactionManager()
  protected async publishReservedReview_(
    id: string,
    input: { images: string[]; status: "published" | "flagged" },
    @MedusaContext() context: Context<EntityManager> = {}
  ): Promise<{ id: string }> {
    const trx = context.transactionManager?.getTransactionContext()
    if (!trx) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Review publication requires a PostgreSQL transaction")
    const [published]: { id: string }[] = await trx("review")
      .where({ id, status: "pending" })
      .whereNull("deleted_at")
      .update({ images: input.images, status: input.status, updated_at: trx.fn.now() })
      .returning("id")
    if (!published) {
      throw new MedusaError(MedusaError.Types.CONFLICT, "Reserved review is not eligible for publication")
    }
    return published
  }

  async deletePendingReview(id: string): Promise<boolean> {
    return this.deletePendingReview_(id)
  }

  @InjectTransactionManager()
  protected async deletePendingReview_(
    id: string,
    @MedusaContext() context: Context<EntityManager> = {}
  ): Promise<boolean> {
    const trx = context.transactionManager?.getTransactionContext()
    if (!trx) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Pending review cleanup requires a PostgreSQL transaction")
    const deleted: { id: string }[] = await trx("review")
      .where({ id, status: "pending" })
      .del()
      .returning("id")
    return deleted.length > 0
  }
}

export default ReviewModuleService
