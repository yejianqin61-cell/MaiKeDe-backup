import { MedusaService } from "@medusajs/framework/utils"
import CouponRedemption from "./models/coupon-redemption"
import CouponRule from "./models/coupon-rule"
import MemberProfilePolicy from "./models/member-profile-policy"
import TagRecommendationRule from "./models/tag-recommendation-rule"
import {
  DEFAULT_MEMBER_PROFILE_POLICY,
  MemberProfilePolicyConfig,
} from "../../lib/customer-tags"

class MemberMarketingModuleService extends MedusaService({
  MemberProfilePolicy,
  TagRecommendationRule,
  CouponRule,
  CouponRedemption,
}) {
  async getEffectiveProfilePolicy(): Promise<MemberProfilePolicyConfig> {
    const rows = await this.listMemberProfilePolicies({}, { take: 1 })
    const row = rows[0]
    if (!row) {
      return { ...DEFAULT_MEMBER_PROFILE_POLICY }
    }
    return {
      require_company_for_enterprise: Boolean(row.require_company_for_enterprise),
      require_company_for_all: Boolean(row.require_company_for_all),
      require_sales_domain: Boolean(row.require_sales_domain),
      require_purchase_purpose: Boolean(row.require_purchase_purpose),
      require_phone: Boolean(row.require_phone),
      privacy_policy_version:
        typeof row.privacy_policy_version === "string" && row.privacy_policy_version.trim()
          ? row.privacy_policy_version.trim()
          : DEFAULT_MEMBER_PROFILE_POLICY.privacy_policy_version,
    }
  }

  async saveEffectiveProfilePolicy(
    nextPolicy: MemberProfilePolicyConfig
  ): Promise<MemberProfilePolicyConfig> {
    const rows = await this.listMemberProfilePolicies({}, { take: 1 })
    const existing = rows[0]
    if (existing) {
      await this.updateMemberProfilePolicies({
        id: existing.id,
        ...nextPolicy,
      } as never)
    } else {
      await this.createMemberProfilePolicies(nextPolicy as never)
    }
    return { ...nextPolicy }
  }
}

export default MemberMarketingModuleService
