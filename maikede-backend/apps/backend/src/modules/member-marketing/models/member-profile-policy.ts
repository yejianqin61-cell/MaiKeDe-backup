import { model } from "@medusajs/framework/utils"

const MemberProfilePolicy = model.define(
  {
    name: "member_profile_policy",
    tableName: "member_profile_policy",
  },
  {
    id: model.id({ prefix: "mpol" }).primaryKey(),
    require_company_for_enterprise: model.boolean().default(true),
    require_company_for_all: model.boolean().default(false),
    require_sales_domain: model.boolean().default(false),
    require_purchase_purpose: model.boolean().default(true),
    require_phone: model.boolean().default(false),
    privacy_policy_version: model.text().default("2026-12-v1"),
  }
)

export default MemberProfilePolicy
