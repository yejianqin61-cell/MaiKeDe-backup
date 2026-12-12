import { PolicyOperation } from "@medusajs/framework/utils"
import { operatorPolicy } from "../../auth/operator-policy"

export const readMembersMarketing = operatorPolicy(
  { resource: "customer", operation: PolicyOperation.read },
  "MEMBER_OPERATOR_READ_IDS",
  "Member & marketing read"
)

export const writeMembersMarketing = operatorPolicy(
  { resource: "customer", operation: PolicyOperation.update },
  "MEMBER_OPERATOR_WRITE_IDS",
  "Member & marketing write"
)

export const exportMemberProfiles = operatorPolicy(
  { resource: "customer", operation: PolicyOperation.read },
  "MEMBER_OPERATOR_EXPORT_IDS",
  "Member profile CSV export"
)
