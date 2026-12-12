import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  requireSignedInAdminActor,
  resolveOperatorCapabilities,
} from "../../../../lib/operator-roles"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("Vary", "Authorization, Cookie")
  const actorId = requireSignedInAdminActor(req, "Operator session capabilities")
  const capabilities = resolveOperatorCapabilities(actorId)
  res.json({ capabilities })
}
