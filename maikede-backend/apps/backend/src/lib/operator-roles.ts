import { authorize } from "@medusajs/framework/http"
import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaModule } from "@medusajs/framework/modules-sdk"
import { MedusaError, Modules, PolicyOperation } from "@medusajs/framework/utils"
import { DEFAULT_SELF_MERCHANT, MERCHANT_ID_PATTERN } from "./merchant-ownership"

export const OPERATOR_ROLE_NAMES = ["merchant_operator", "platform_admin"] as const
export type OperatorRoleName = (typeof OPERATOR_ROLE_NAMES)[number]

export type OperatorCapabilities = {
  actor_id: string
  roles: OperatorRoleName[]
  report_scope: "platform" | "merchant" | "none"
  allowed_merchant_ids: string[]
  surfaces: {
    merchant_workspace: { read: boolean; write: boolean }
    inquiries: { read: boolean; write: boolean }
    product_questions: { read: boolean; write: boolean }
    refunds_after_sales: { read: boolean; write: boolean }
    sales_reports: { read: boolean }
    platform_product_audits: { read: boolean; write: boolean }
    site_ops: { read: boolean; write: boolean }
    members_marketing: { read: boolean; write: boolean; export: boolean }
  }
  navigation: {
    show_merchant_workspace: boolean
    show_sales_reports: boolean
    show_platform_governance: boolean
    show_site_ops: boolean
    show_members_marketing: boolean
  }
}

export const RESERVED_PLATFORM_PRODUCT_METADATA_KEYS = [
  "platform_audit_status",
  "platform_audited_by",
  "platform_audited_at",
  "platform_audit_note",
  "platform_audit_submitted_at",
  "platform_audit_submitted_by",
] as const

export const PRODUCT_AUDIT_STATUSES = [
  "unsubmitted",
  "pending",
  "approved",
  "rejected",
] as const
export type ProductAuditStatus = (typeof PRODUCT_AUDIT_STATUSES)[number]

export const SAFE_OPERATOR_ID_PATTERN = /^[A-Za-z0-9_:@.-]{1,128}$/

export function parseOperatorAllowlist(raw: string | undefined): Set<string> {
  const set = new Set<string>()
  if (!raw || typeof raw !== "string") return set
  for (const part of raw.split(",")) {
    const trimmed = part.trim()
    if (trimmed && SAFE_OPERATOR_ID_PATTERN.test(trimmed)) {
      set.add(trimmed)
    }
  }
  return set
}

export function isOperatorInAnyEnv(
  actorId: string,
  envNames: ReadonlyArray<string>,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!actorId || !SAFE_OPERATOR_ID_PATTERN.test(actorId)) return false
  for (const name of envNames) {
    if (parseOperatorAllowlist(env[name]).has(actorId)) {
      return true
    }
  }
  return false
}

export function resolveOperatorCapabilities(
  actorId: string,
  env: NodeJS.ProcessEnv = process.env
): OperatorCapabilities {
  const merchantWorkspaceRead = isOperatorInAnyEnv(actorId, ["MERCHANT_OPERATOR_READ_IDS"], env)
  const merchantWorkspaceWrite = isOperatorInAnyEnv(actorId, ["MERCHANT_OPERATOR_WRITE_IDS"], env)
  const inquiriesRead = isOperatorInAnyEnv(
    actorId,
    ["INQUIRY_OPERATOR_READ_IDS", "MERCHANT_OPERATOR_READ_IDS"],
    env
  )
  const inquiriesWrite = isOperatorInAnyEnv(
    actorId,
    ["INQUIRY_OPERATOR_WRITE_IDS", "MERCHANT_OPERATOR_WRITE_IDS"],
    env
  )
  const questionsRead = isOperatorInAnyEnv(actorId, ["QUESTION_MODERATOR_READ_IDS"], env)
  const questionsWrite = isOperatorInAnyEnv(actorId, ["QUESTION_MODERATOR_WRITE_IDS"], env)
  const refundsRead = isOperatorInAnyEnv(actorId, ["REFUND_OPERATOR_READ_IDS"], env)
  const refundsWrite = isOperatorInAnyEnv(actorId, ["REFUND_OPERATOR_WRITE_IDS"], env)

  const platformAuditRead = isOperatorInAnyEnv(actorId, ["PLATFORM_ADMIN_READ_IDS"], env)
  const platformAuditWrite = isOperatorInAnyEnv(actorId, ["PLATFORM_ADMIN_WRITE_IDS"], env)
  const siteOpsRead = isOperatorInAnyEnv(actorId, ["SITE_OPS_OPERATOR_READ_IDS"], env)
  const siteOpsWrite = isOperatorInAnyEnv(actorId, ["SITE_OPS_OPERATOR_WRITE_IDS"], env)
  const membersRead = isOperatorInAnyEnv(actorId, ["MEMBER_OPERATOR_READ_IDS"], env)
  const membersWrite = isOperatorInAnyEnv(actorId, ["MEMBER_OPERATOR_WRITE_IDS"], env)
  const membersExport = isOperatorInAnyEnv(actorId, ["MEMBER_OPERATOR_EXPORT_IDS"], env)

  const merchantReportRead = isOperatorInAnyEnv(
    actorId,
    ["SALES_REPORT_READ_IDS", "MERCHANT_OPERATOR_READ_IDS"],
    env
  )
  const salesReportsRead = platformAuditRead || merchantReportRead

  const report_scope: "platform" | "merchant" | "none" = platformAuditRead
    ? "platform"
    : merchantReportRead
      ? "merchant"
      : "none"

  const allowed_merchant_ids =
    report_scope === "platform"
      ? ["*"]
      : report_scope === "merchant"
        ? [DEFAULT_SELF_MERCHANT.merchant_id]
        : []

  const roles: OperatorRoleName[] = []
  if (
    merchantWorkspaceRead ||
    merchantWorkspaceWrite ||
    inquiriesRead ||
    inquiriesWrite ||
    questionsRead ||
    questionsWrite ||
    refundsRead ||
    refundsWrite ||
    merchantReportRead
  ) {
    roles.push("merchant_operator")
  }
  if (
    platformAuditRead ||
    platformAuditWrite ||
    siteOpsRead ||
    siteOpsWrite ||
    membersRead ||
    membersWrite ||
    membersExport
  ) {
    roles.push("platform_admin")
  }

  return {
    actor_id: actorId,
    roles,
    report_scope,
    allowed_merchant_ids,
    surfaces: {
      merchant_workspace: { read: merchantWorkspaceRead, write: merchantWorkspaceWrite },
      inquiries: { read: inquiriesRead, write: inquiriesWrite },
      product_questions: { read: questionsRead, write: questionsWrite },
      refunds_after_sales: { read: refundsRead, write: refundsWrite },
      sales_reports: { read: salesReportsRead },
      platform_product_audits: { read: platformAuditRead, write: platformAuditWrite },
      site_ops: { read: siteOpsRead, write: siteOpsWrite },
      members_marketing: { read: membersRead, write: membersWrite, export: membersExport },
    },
    navigation: {
      show_merchant_workspace: merchantWorkspaceRead || merchantWorkspaceWrite,
      show_sales_reports: salesReportsRead,
      show_platform_governance: platformAuditRead || platformAuditWrite,
      show_site_ops: siteOpsRead || siteOpsWrite,
      show_members_marketing: membersRead || membersWrite || membersExport,
    },
  }
}

export function requireSignedInAdminActor(req: MedusaRequest, action: string): string {
  const request = req as AuthenticatedMedusaRequest
  const auth = request.auth_context
  if (
    auth?.actor_type !== "user" ||
    typeof auth.actor_id !== "string" ||
    !auth.actor_id ||
    typeof auth.auth_identity_id !== "string" ||
    !auth.auth_identity_id.trim() ||
    !SAFE_OPERATOR_ID_PATTERN.test(auth.actor_id)
  ) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      `${action} requires a signed-in admin user`
    )
  }
  return auth.actor_id
}

export function multiEnvOperatorPolicy(
  policies: Parameters<typeof authorize>[0],
  envSettings: ReadonlyArray<string>,
  action: string
) {
  const rbacPolicy = authorize(policies)
  return (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    let actorId: string
    try {
      actorId = requireSignedInAdminActor(req, action)
    } catch (err) {
      return next(err)
    }
    if (MedusaModule.isInstalled(Modules.RBAC)) {
      return rbacPolicy(req as AuthenticatedMedusaRequest, res, next)
    }
    if (!isOperatorInAnyEnv(actorId, envSettings)) {
      return next(
        new MedusaError(MedusaError.Types.FORBIDDEN, `${action} permission is required`)
      )
    }
    return next()
  }
}

export const requireAuthenticatedAdminSession = (
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  try {
    requireSignedInAdminActor(req, "Operator session capabilities")
    return next()
  } catch (err) {
    return next(err)
  }
}

export const readMerchantWorkspace = multiEnvOperatorPolicy(
  { resource: "store", operation: PolicyOperation.read },
  ["MERCHANT_OPERATOR_READ_IDS"],
  "Merchant workspace read"
)

export const writeMerchantWorkspace = multiEnvOperatorPolicy(
  { resource: "product", operation: PolicyOperation.update },
  ["MERCHANT_OPERATOR_WRITE_IDS"],
  "Merchant workspace write"
)

export const readInquiries = multiEnvOperatorPolicy(
  { resource: "order", operation: PolicyOperation.read },
  ["INQUIRY_OPERATOR_READ_IDS", "MERCHANT_OPERATOR_READ_IDS"],
  "Inquiry queue read"
)

export const writeInquiries = multiEnvOperatorPolicy(
  { resource: "order", operation: PolicyOperation.update },
  ["INQUIRY_OPERATOR_WRITE_IDS", "MERCHANT_OPERATOR_WRITE_IDS"],
  "Inquiry quote write"
)

export const readSalesReports = multiEnvOperatorPolicy(
  { resource: "order", operation: PolicyOperation.read },
  ["SALES_REPORT_READ_IDS", "MERCHANT_OPERATOR_READ_IDS", "PLATFORM_ADMIN_READ_IDS"],
  "Sales report read"
)

export const readPlatformGovernance = multiEnvOperatorPolicy(
  { resource: "product", operation: PolicyOperation.read },
  ["PLATFORM_ADMIN_READ_IDS"],
  "Platform governance read"
)

export const writePlatformGovernance = multiEnvOperatorPolicy(
  { resource: "product", operation: PolicyOperation.update },
  ["PLATFORM_ADMIN_WRITE_IDS"],
  "Platform governance write"
)

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function inspectProductMutationEntry(
  entry: unknown,
  isPlatformWriter: boolean
): string | null {
  if (!isPlainRecord(entry)) return null
  if (Object.prototype.hasOwnProperty.call(entry, "metadata")) {
    const meta = entry.metadata
    if (meta === null) {
      if (!isPlatformWriter) {
        return "Only platform governance operators can clear entire product metadata"
      }
      return null
    }
    if (meta !== undefined && !isPlainRecord(meta)) {
      return "Product metadata must be a plain object"
    }
    if (isPlainRecord(meta)) {
      if (!isPlatformWriter) {
        for (const reservedKey of RESERVED_PLATFORM_PRODUCT_METADATA_KEYS) {
          if (Object.prototype.hasOwnProperty.call(meta, reservedKey)) {
            return `Only platform governance operators can modify metadata.${reservedKey}`
          }
        }
        if (Object.prototype.hasOwnProperty.call(meta, "merchant_id")) {
          const mid = meta.merchant_id
          if (mid !== undefined && mid !== DEFAULT_SELF_MERCHANT.merchant_id) {
            return `Merchant operators can only assign products to ${DEFAULT_SELF_MERCHANT.merchant_id}`
          }
        }
      } else if (Object.prototype.hasOwnProperty.call(meta, "merchant_id")) {
        const mid = meta.merchant_id
        if (
          mid !== null &&
          mid !== undefined &&
          (typeof mid !== "string" || !MERCHANT_ID_PATTERN.test(mid.trim()))
        ) {
          return "metadata.merchant_id must match merch_[a-z0-9_-]{2,64}"
        }
      }
    }
  }
  return null
}

export function findForbiddenProductPayloadReason(
  payload: unknown,
  actorId: string | null,
  env: NodeJS.ProcessEnv = process.env
): string | null {
  if (!isPlainRecord(payload)) return null
  const isPlatformWriter = Boolean(
    actorId && isOperatorInAnyEnv(actorId, ["PLATFORM_ADMIN_WRITE_IDS"], env)
  )
  const topReason = inspectProductMutationEntry(payload, isPlatformWriter)
  if (topReason) return topReason

  for (const listKey of ["create", "update"] as const) {
    const arr = payload[listKey]
    if (Array.isArray(arr)) {
      for (const item of arr) {
        const reason = inspectProductMutationEntry(item, isPlatformWriter)
        if (reason) return reason
      }
    }
  }
  return null
}

export function sanitizeProductMetadataRecord(
  existing: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  const clean: Record<string, unknown> = {}
  if (!existing || typeof existing !== "object" || Array.isArray(existing)) {
    return clean
  }
  for (const [key, value] of Object.entries(existing)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      continue
    }
    clean[key] = value
  }
  return clean
}

export function readProductAuditStatus(
  metadata: Record<string, unknown> | null | undefined
): ProductAuditStatus {
  const raw = metadata?.platform_audit_status
  if (
    typeof raw === "string" &&
    (PRODUCT_AUDIT_STATUSES as readonly string[]).includes(raw)
  ) {
    return raw as ProductAuditStatus
  }
  return "unsubmitted"
}
