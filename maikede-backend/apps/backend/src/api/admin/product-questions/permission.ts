import { authorize } from "@medusajs/framework/http"
import type { AuthenticatedMedusaRequest, MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaModule } from "@medusajs/framework/modules-sdk"
import { MedusaError, Modules, PolicyOperation } from "@medusajs/framework/utils"

function questionPermission(operation: typeof PolicyOperation.read | typeof PolicyOperation.update, setting: string) {
  const policy = authorize({ resource: "product", operation })
  return (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const request = req as AuthenticatedMedusaRequest
    const auth = request.auth_context
    if (auth?.actor_type !== "user" || !auth.actor_id || !auth.auth_identity_id) {
      return next(new MedusaError(MedusaError.Types.UNAUTHORIZED, "Question moderation requires a signed-in admin user"))
    }
    if (MedusaModule.isInstalled(Modules.RBAC)) return policy(request, res, next)
    const operators = process.env[setting]?.split(",") ?? []
    if (!operators.some((operator) => operator.trim() === auth.actor_id)) {
      return next(new MedusaError(MedusaError.Types.FORBIDDEN, "Question moderation permission is required"))
    }
    return next()
  }
}

export const readProductQuestions = questionPermission(PolicyOperation.read, "QUESTION_MODERATOR_READ_IDS")
export const moderateProductQuestions = questionPermission(PolicyOperation.update, "QUESTION_MODERATOR_WRITE_IDS")
