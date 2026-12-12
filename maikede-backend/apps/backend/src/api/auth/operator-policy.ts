import { authorize } from "@medusajs/framework/http"
import type { AuthenticatedMedusaRequest, MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaModule } from "@medusajs/framework/modules-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"

export function operatorPolicy(policies: Parameters<typeof authorize>[0], setting: string, action: string) {
  const policy = authorize(policies)
  return (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const request = req as AuthenticatedMedusaRequest
    const auth = request.auth_context
    if (auth?.actor_type !== "user" || !auth.actor_id || !auth.auth_identity_id) {
      return next(new MedusaError(MedusaError.Types.UNAUTHORIZED, `${action} requires a signed-in admin user`))
    }
    if (MedusaModule.isInstalled(Modules.RBAC)) return policy(request, res, next)
    const operators = process.env[setting]?.split(",") ?? []
    if (!operators.some((operator) => operator.trim() === auth.actor_id)) {
      return next(new MedusaError(MedusaError.Types.FORBIDDEN, `${action} permission is required`))
    }
    return next()
  }
}
