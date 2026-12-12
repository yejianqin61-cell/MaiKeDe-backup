import { PolicyOperation } from "@medusajs/framework/utils"
import { operatorPolicy } from "../../auth/operator-policy"

export const readProductQuestions = operatorPolicy(
  { resource: "product", operation: PolicyOperation.read }, "QUESTION_MODERATOR_READ_IDS", "Question moderation",
)
export const moderateProductQuestions = operatorPolicy(
  { resource: "product", operation: PolicyOperation.update }, "QUESTION_MODERATOR_WRITE_IDS", "Question moderation",
)
