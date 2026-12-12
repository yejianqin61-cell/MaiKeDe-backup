import { PolicyOperation } from "@medusajs/framework/utils"
import { operatorPolicy } from "../../auth/operator-policy"

export const readSiteOps = operatorPolicy(
  { resource: "store", operation: PolicyOperation.read },
  "SITE_OPS_OPERATOR_READ_IDS",
  "Site operations read"
)

export const writeSiteOps = operatorPolicy(
  { resource: "store", operation: PolicyOperation.update },
  "SITE_OPS_OPERATOR_WRITE_IDS",
  "Site operations write"
)
