export const ACCOUNT_TYPES = ["individual", "enterprise"] as const
export type AccountType = (typeof ACCOUNT_TYPES)[number]

export const SALES_DOMAINS = [
  "household",
  "gifts",
  "optoelectronics_lighting",
  "umbrellas",
  "appliances",
  "multi_category",
] as const
export type SalesDomain = (typeof SALES_DOMAINS)[number]

export const PURCHASE_PURPOSES = [
  "personal_retail",
  "enterprise_procurement",
  "corporate_gifting",
  "distributor_resale",
] as const
export type PurchasePurpose = (typeof PURCHASE_PURPOSES)[number]

export type MemberProfilePolicyConfig = {
  require_company_for_enterprise: boolean
  require_company_for_all: boolean
  require_sales_domain: boolean
  require_purchase_purpose: boolean
  require_phone: boolean
  privacy_policy_version: string
}

export const DEFAULT_MEMBER_PROFILE_POLICY: MemberProfilePolicyConfig = Object.freeze({
  require_company_for_enterprise: true,
  require_company_for_all: false,
  require_sales_domain: false,
  require_purchase_purpose: true,
  require_phone: false,
  privacy_policy_version: "2026-12-v1",
})

export type NormalizedCustomerProfile = {
  account_type: AccountType
  company_name: string | null
  sales_domain: SalesDomain | null
  purchase_purpose: PurchasePurpose | null
  country_code: string | null
  phone: string | null
  privacy_consent_accepted: boolean
  privacy_consent_at: string | null
  privacy_policy_version: string | null
}

const ENTERPRISE_PURPOSES = new Set<string>([
  "enterprise_procurement",
  "corporate_gifting",
  "distributor_resale",
])

const SYSTEM_TAG_PREFIXES = ["purpose:", "domain:", "region:"]
const SYSTEM_EXACT_TAGS = new Set(["enterprise_buyer", "individual_buyer"])
const CUSTOM_TAG_PATTERN = /^[a-z0-9][a-z0-9:_-]{1,63}$/

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function cleanSingleLine(raw: unknown, maxLen: number): string | null | "invalid" {
  if (raw === undefined || raw === null || raw === "") return null
  if (typeof raw !== "string") return "invalid"
  if (/[\u0000-\u001f\u007f]/.test(raw)) return "invalid"
  const collapsed = raw.replace(/\s+/g, " ").trim()
  if (!collapsed) return null
  return collapsed.length <= maxLen ? collapsed : "invalid"
}

export function validateMemberPolicyUpdate(
  body: unknown,
  current: MemberProfilePolicyConfig = DEFAULT_MEMBER_PROFILE_POLICY
): { value: MemberProfilePolicyConfig } | { error: string } {
  if (!isPlainRecord(body) || Object.keys(body).length === 0) {
    return { error: "Policy update must be a non-empty object" }
  }
  const allowed = new Set([
    "require_company_for_enterprise",
    "require_company_for_all",
    "require_sales_domain",
    "require_purchase_purpose",
    "require_phone",
    "privacy_policy_version",
  ])
  for (const k of Object.keys(body)) {
    if (!allowed.has(k)) return { error: `Unexpected policy field: ${k}` }
  }

  const boolField = (key: keyof MemberProfilePolicyConfig): boolean | "invalid" => {
    if (!(key in body)) return Boolean(current[key])
    return typeof body[key] === "boolean" ? (body[key] as boolean) : "invalid"
  }

  const r1 = boolField("require_company_for_enterprise")
  const r2 = boolField("require_company_for_all")
  const r3 = boolField("require_sales_domain")
  const r4 = boolField("require_purchase_purpose")
  const r5 = boolField("require_phone")
  if ([r1, r2, r3, r4, r5].includes("invalid")) {
    return { error: "Required flags must be booleans" }
  }

  let version = current.privacy_policy_version
  if ("privacy_policy_version" in body) {
    if (
      typeof body.privacy_policy_version !== "string" ||
      !/^[A-Za-z0-9._-]{2,32}$/.test(body.privacy_policy_version.trim())
    ) {
      return { error: "Invalid privacy_policy_version" }
    }
    version = body.privacy_policy_version.trim()
  }

  return {
    value: {
      require_company_for_enterprise: r1 as boolean,
      require_company_for_all: r2 as boolean,
      require_sales_domain: r3 as boolean,
      require_purchase_purpose: r4 as boolean,
      require_phone: r5 as boolean,
      privacy_policy_version: version,
    },
  }
}

function stripControlText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== "string") return null
  const cleaned = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim()
  return cleaned ? cleaned.slice(0, maxLen) : null
}

export function readCompatibleCustomerProfile(customer: {
  phone?: string | null
  metadata?: Record<string, unknown> | null
} | null | undefined): NormalizedCustomerProfile & {
  tags: string[]
  legacy_incomplete: boolean
} {
  const meta = isPlainRecord(customer?.metadata) ? customer.metadata : {}
  const rawType = meta.account_type
  const company = stripControlText(meta.company_name, 160)
  const purpose =
    typeof meta.purchase_purpose === "string" &&
    (PURCHASE_PURPOSES as readonly string[]).includes(meta.purchase_purpose)
      ? (meta.purchase_purpose as PurchasePurpose)
      : null
  const domain =
    typeof meta.sales_domain === "string" &&
    (SALES_DOMAINS as readonly string[]).includes(meta.sales_domain)
      ? (meta.sales_domain as SalesDomain)
      : null
  const country =
    typeof meta.country_code === "string" && /^[a-z]{2}$/i.test(meta.country_code.trim())
      ? meta.country_code.trim().toLowerCase()
      : null
  const phoneVal = stripControlText(customer?.phone, 32) ?? stripControlText(meta.phone, 32)

  const inferredEnterprise =
    rawType === "enterprise" ||
    Boolean(company) ||
    (purpose !== null && ENTERPRISE_PURPOSES.has(purpose))

  const account_type: AccountType = inferredEnterprise ? "enterprise" : "individual"
  const consentAccepted = meta.privacy_consent_accepted === true
  const consentAt =
    typeof meta.privacy_consent_at === "string" && !Number.isNaN(Date.parse(meta.privacy_consent_at))
      ? new Date(meta.privacy_consent_at).toISOString()
      : null
  const policyVersion = stripControlText(meta.privacy_policy_version, 32)

  const existingTags = Array.isArray(meta.customer_tags)
    ? meta.customer_tags.filter((t): t is string => typeof t === "string")
    : []

  const tags = deriveCustomerTags({
    existingTags,
    metadata: {
      account_type,
      company_name: company,
      sales_domain: domain,
      purchase_purpose: purpose,
      country_code: country,
    },
  })

  const legacy_incomplete = !consentAccepted || (purpose === null && rawType === undefined)

  return {
    account_type,
    company_name: company,
    sales_domain: domain,
    purchase_purpose: purpose,
    country_code: country,
    phone: phoneVal,
    privacy_consent_accepted: consentAccepted,
    privacy_consent_at: consentAt,
    privacy_policy_version: policyVersion,
    tags,
    legacy_incomplete,
  }
}

export function validateCustomerProfileSubmission(
  body: unknown,
  policy: MemberProfilePolicyConfig = DEFAULT_MEMBER_PROFILE_POLICY,
  nowIso = new Date().toISOString()
):
  | {
      value: NormalizedCustomerProfile & { tags: string[] }
    }
  | { error: string } {
  if (!isPlainRecord(body)) return { error: "Profile payload must be an object" }
  const allowed = new Set([
    "account_type",
    "company_name",
    "sales_domain",
    "purchase_purpose",
    "country_code",
    "phone",
    "privacy_consent_accepted",
  ])
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return { error: `Unexpected profile field: ${key}` }
  }

  if (body.privacy_consent_accepted !== true) {
    return { error: "Explicit privacy policy consent is required" }
  }

  const rawType = body.account_type === undefined ? "individual" : body.account_type
  if (typeof rawType !== "string" || !(ACCOUNT_TYPES as readonly string[]).includes(rawType)) {
    return { error: "account_type must be individual or enterprise" }
  }

  const company = cleanSingleLine(body.company_name, 160)
  if (company === "invalid") return { error: "Invalid company_name" }

  let domain: SalesDomain | null = null
  if (body.sales_domain !== undefined && body.sales_domain !== null && body.sales_domain !== "") {
    if (
      typeof body.sales_domain !== "string" ||
      !(SALES_DOMAINS as readonly string[]).includes(body.sales_domain)
    ) {
      return { error: "Invalid sales_domain" }
    }
    domain = body.sales_domain as SalesDomain
  }

  let purpose: PurchasePurpose | null = null
  if (
    body.purchase_purpose !== undefined &&
    body.purchase_purpose !== null &&
    body.purchase_purpose !== ""
  ) {
    if (
      typeof body.purchase_purpose !== "string" ||
      !(PURCHASE_PURPOSES as readonly string[]).includes(body.purchase_purpose)
    ) {
      return { error: "Invalid purchase_purpose" }
    }
    purpose = body.purchase_purpose as PurchasePurpose
  }

  let country: string | null = null
  if (body.country_code !== undefined && body.country_code !== null && body.country_code !== "") {
    if (typeof body.country_code !== "string" || !/^[a-z]{2}$/i.test(body.country_code.trim())) {
      return { error: "Invalid ISO-2 country_code" }
    }
    country = body.country_code.trim().toLowerCase()
  }

  let phone: string | null = null
  if (body.phone !== undefined && body.phone !== null && body.phone !== "") {
    if (typeof body.phone !== "string" || !/^\+?[0-9][0-9 -]{5,22}$/.test(body.phone.trim())) {
      return { error: "Invalid phone number format" }
    }
    phone = body.phone.trim()
  }

  const isEnterprise =
    rawType === "enterprise" ||
    Boolean(company) ||
    (purpose !== null && ENTERPRISE_PURPOSES.has(purpose))
  const effectiveType: AccountType = isEnterprise ? "enterprise" : "individual"

  if (policy.require_company_for_all && !company) {
    return { error: "company_name is required by current registration policy" }
  }
  if (policy.require_company_for_enterprise && effectiveType === "enterprise" && !company) {
    return { error: "company_name is required for enterprise accounts" }
  }
  if (policy.require_sales_domain && !domain) {
    return { error: "sales_domain is required by current registration policy" }
  }
  if (policy.require_purchase_purpose && !purpose) {
    return { error: "purchase_purpose is required by current registration policy" }
  }
  if (policy.require_phone && !phone) {
    return { error: "phone is required by current registration policy" }
  }

  const tags = deriveCustomerTags({
    metadata: {
      account_type: effectiveType,
      company_name: company,
      sales_domain: domain,
      purchase_purpose: purpose,
      country_code: country,
    },
  })

  return {
    value: {
      account_type: effectiveType,
      company_name: company,
      sales_domain: domain,
      purchase_purpose: purpose,
      country_code: country,
      phone,
      privacy_consent_accepted: true,
      privacy_consent_at: nowIso,
      privacy_policy_version: policy.privacy_policy_version,
      tags,
    },
  }
}

export function isManagedSystemTag(tag: string): boolean {
  if (SYSTEM_EXACT_TAGS.has(tag)) return true
  return SYSTEM_TAG_PREFIXES.some((prefix) => tag.startsWith(prefix))
}

export function deriveCustomerTags(input?: {
  existingTags?: ReadonlyArray<unknown>
  metadata?: Record<string, unknown> | null
}): string[] {
  const preservedCustomTags = new Set<string>()
  for (const raw of input?.existingTags ?? []) {
    if (typeof raw !== "string") continue
    const normalized = raw.trim().toLowerCase()
    if (!CUSTOM_TAG_PATTERN.test(normalized)) continue
    if (!isManagedSystemTag(normalized)) {
      preservedCustomTags.add(normalized)
    }
  }

  const meta = isPlainRecord(input?.metadata) ? input.metadata : {}
  const accountType = meta.account_type
  const companyName = typeof meta.company_name === "string" ? meta.company_name.trim() : ""
  const purpose =
    typeof meta.purchase_purpose === "string" &&
    (PURCHASE_PURPOSES as readonly string[]).includes(meta.purchase_purpose)
      ? meta.purchase_purpose
      : ""
  const domain =
    typeof meta.sales_domain === "string" &&
    (SALES_DOMAINS as readonly string[]).includes(meta.sales_domain)
      ? meta.sales_domain
      : ""
  const country =
    typeof meta.country_code === "string" && /^[a-z]{2}$/i.test(meta.country_code.trim())
      ? meta.country_code.trim().toLowerCase()
      : ""

  const isEnterprise =
    accountType === "enterprise" ||
    companyName.length > 0 ||
    (purpose.length > 0 && ENTERPRISE_PURPOSES.has(purpose))

  const result = new Set<string>(preservedCustomTags)
  result.add(isEnterprise ? "enterprise_buyer" : "individual_buyer")
  if (purpose) result.add(`purpose:${purpose}`)
  if (domain) result.add(`domain:${domain}`)
  if (country) result.add(`region:${country}`)

  return [...result].sort()
}

export function sanitizeCsvCell(raw: unknown): string {
  if (raw === null || raw === undefined) return ""
  const cleaned = String(raw)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "")
    .replace(/\r\n|\r|\n/g, " ")
  const dangerousFormula =
    /^[\s\u0085\u200b-\u200f\u2028-\u202f\u2060\ufeff]*[=+\-@|\t]/.test(cleaned)
  const neutralized = dangerousFormula ? `'${cleaned}` : cleaned
  if (/[",]/.test(neutralized) || dangerousFormula || neutralized !== neutralized.trim()) {
    return `"${neutralized.replace(/"/g, '""')}"`
  }
  return neutralized
}

export function serializeCustomerProfilesToCsv(
  rows: ReadonlyArray<{
    id: string
    email: string
    first_name?: string | null
    last_name?: string | null
    account_type: string
    company_name?: string | null
    sales_domain?: string | null
    purchase_purpose?: string | null
    country_code?: string | null
    tags: ReadonlyArray<string>
    privacy_consent_at?: string | null
  }>
): string {
  const header = [
    "Customer ID",
    "Email",
    "First Name",
    "Last Name",
    "Account Type",
    "Company Name",
    "Sales Domain",
    "Purchase Purpose",
    "Country",
    "Tags",
    "Privacy Consent At",
  ].join(",")

  const lines = rows.map((row) =>
    [
      sanitizeCsvCell(row.id),
      sanitizeCsvCell(row.email),
      sanitizeCsvCell(row.first_name ?? ""),
      sanitizeCsvCell(row.last_name ?? ""),
      sanitizeCsvCell(row.account_type),
      sanitizeCsvCell(row.company_name ?? ""),
      sanitizeCsvCell(row.sales_domain ?? ""),
      sanitizeCsvCell(row.purchase_purpose ?? ""),
      sanitizeCsvCell(row.country_code ?? ""),
      sanitizeCsvCell(row.tags.join("|")),
      sanitizeCsvCell(row.privacy_consent_at ?? ""),
    ].join(",")
  )

  return [header, ...lines].join("\n") + "\n"
}
