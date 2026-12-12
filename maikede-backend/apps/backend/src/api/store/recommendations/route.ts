import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { readCompatibleCustomerProfile } from "../../../lib/customer-tags"
import { MEMBER_MARKETING_MODULE } from "../../../modules/member-marketing"
import type MemberMarketingModuleService from "../../../modules/member-marketing/service"

const CUSTOMER_ID_RE = /^cus_[A-Za-z0-9_-]{1,128}$/

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("Vary", "Authorization, Cookie")

  const auth = (req as unknown as { auth_context?: { actor_id?: string; actor_type?: string } })
    .auth_context
  const customerId =
    auth?.actor_type === "customer" &&
    typeof auth.actor_id === "string" &&
    CUSTOMER_ID_RE.test(auth.actor_id)
      ? auth.actor_id
      : null
  const claimedHeader = typeof req.header === "function" ? req.header("x-customer-id") : undefined
  if (claimedHeader && claimedHeader !== customerId) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "x-customer-id does not match the authenticated customer"
    )
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  let tags: string[] = ["guest"]
  let segment: "enterprise" | "individual" | "guest" = "guest"

  if (customerId) {
    const { data: customers } = await query.graph({
      entity: "customer",
      fields: ["id", "phone", "metadata"],
      filters: { id: customerId },
    })
    const customer = Array.isArray(customers) ? customers[0] : undefined
    if (customer && customer.id === customerId) {
      const profile = readCompatibleCustomerProfile(customer as never)
      tags = profile.tags
      segment = tags.includes("enterprise_buyer") ? "enterprise" : "individual"
    }
  }

  const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
  const activeRules = await service.listTagRecommendationRules(
    { is_active: true },
    { take: 100, order: { priority: "DESC" } }
  )

  const matchedRule = activeRules.find((rule) => tags.includes(rule.target_tag))
  const isEnterprise = segment === "enterprise"

  const productHandles: string[] = Array.isArray(matchedRule?.product_handles)
    ? (matchedRule!.product_handles as string[])
    : []

  res.json({
    segment,
    matched_tags: tags,
    title_en:
      matchedRule?.title_en ??
      (isEnterprise
        ? "Enterprise Procurement & Custom OEM Selection"
        : "Curated Retail Highlights"),
    title_zh:
      matchedRule?.title_zh ??
      (isEnterprise ? "企业集采与定制化精选商品" : "精选零售好物推荐"),
    subtitle_en:
      matchedRule?.subtitle_en ??
      (isEnterprise
        ? "Tailored volume pricing and custom logo/specification quoting available."
        : "Everyday household, umbrella, and lighting essentials."),
    subtitle_zh:
      matchedRule?.subtitle_zh ??
      (isEnterprise
        ? "支持批量阶梯报价、企业礼品印制与规格定制询价。"
        : "家庭生活、晴雨伞具与光电照明精选。"),
    show_custom_inquiry_cta: matchedRule
      ? Boolean(matchedRule.show_custom_inquiry_cta)
      : isEnterprise,
    inquiry_entry_href: "/store",
    product_handles: productHandles,
  })
}
