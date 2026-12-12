import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { requestCustomerId } from "../../../../auth/customer-author"
import {
  deriveCustomerTags,
  readCompatibleCustomerProfile,
  validateCustomerProfileSubmission,
} from "../../../../../lib/customer-tags"
import { MEMBER_MARKETING_MODULE } from "../../../../../modules/member-marketing"
import type MemberMarketingModuleService from "../../../../../modules/member-marketing/service"

const FORBIDDEN_META_KEYS = new Set(["__proto__", "constructor", "prototype"])

function cloneSafeMetadata(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const copy: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!FORBIDDEN_META_KEYS.has(k)) copy[k] = v
  }
  return copy
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("Vary", "Authorization, Cookie")
  const customerId = requestCustomerId(req)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "customer",
    fields: ["id", "email", "first_name", "last_name", "phone", "metadata"],
    filters: { id: customerId },
  })
  const customer = Array.isArray(data) ? data[0] : undefined
  if (!customer || customer.id !== customerId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Customer account not found")
  }
  const profile = readCompatibleCustomerProfile(customer as never)
  res.json({
    customer_id: customer.id,
    email: customer.email,
    profile,
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("Vary", "Authorization, Cookie")
  const customerId = requestCustomerId(req)
  const policyService = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
  const policy = await policyService.getEffectiveProfilePolicy()

  const validated = validateCustomerProfileSubmission(req.body, policy)
  if ("error" in validated) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, validated.error)
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "customer",
    fields: ["id", "email", "phone", "metadata"],
    filters: { id: customerId },
  })
  const existing = Array.isArray(data) ? data[0] : undefined
  if (!existing || existing.id !== customerId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Customer account not found")
  }

  const existingMeta = cloneSafeMetadata(existing.metadata)
  const existingTags = Array.isArray(existingMeta.customer_tags)
    ? existingMeta.customer_tags
    : []

  const mergedTags = deriveCustomerTags({
    existingTags,
    metadata: {
      account_type: validated.value.account_type,
      company_name: validated.value.company_name,
      sales_domain: validated.value.sales_domain,
      purchase_purpose: validated.value.purchase_purpose,
      country_code: validated.value.country_code,
    },
  })

  const priorConsentAt =
    typeof existingMeta.privacy_consent_at === "string" &&
    existingMeta.privacy_policy_version === validated.value.privacy_policy_version
      ? existingMeta.privacy_consent_at
      : validated.value.privacy_consent_at

  const nextMeta = {
    ...existingMeta,
    account_type: validated.value.account_type,
    company_name: validated.value.company_name,
    sales_domain: validated.value.sales_domain,
    purchase_purpose: validated.value.purchase_purpose,
    country_code: validated.value.country_code,
    privacy_consent_accepted: true,
    privacy_consent_at: priorConsentAt,
    privacy_policy_version: validated.value.privacy_policy_version,
    customer_tags: mergedTags,
  }

  const customerService = req.scope.resolve(Modules.CUSTOMER)
  await customerService.updateCustomers(customerId, {
    ...(validated.value.phone ? { phone: validated.value.phone } : {}),
    metadata: nextMeta,
  })

  const profile = readCompatibleCustomerProfile({
    phone: validated.value.phone ?? existing.phone,
    metadata: nextMeta,
  })
  res.status(200).json({
    customer_id: customerId,
    profile,
  })
}
