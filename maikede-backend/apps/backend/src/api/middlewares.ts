import { authenticate, configureStoreSearch, defineMiddlewares, validateAndTransformBody } from "@medusajs/framework/http"
import type { AuthenticatedMedusaRequest, MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, PolicyOperation } from "@medusajs/framework/utils"
import { DEFAULT_SELF_MERCHANT, resolveProductMerchant } from "../lib/merchant-ownership"
import {
  SAFE_OPERATOR_ID_PATTERN,
  findForbiddenProductPayloadReason,
  isOperatorInAnyEnv,
  readInquiries,
  readMerchantWorkspace,
  readPlatformGovernance,
  readProductAuditStatus,
  readSalesReports,
  requireAuthenticatedAdminSession,
  writeInquiries,
  writeMerchantWorkspace,
  writePlatformGovernance,
} from "../lib/operator-roles"
import { exceedsReviewRequestByteLimit, MAX_REVIEW_REQUEST_BYTES } from "../lib/review-input"
import { operatorPolicy } from "./auth/operator-policy"
import { moderateProductQuestions, readProductQuestions } from "./admin/product-questions/permission"
import { exportMemberProfiles, readMembersMarketing, writeMembersMarketing } from "./admin/members/permission"
import { readSiteOps, writeSiteOps } from "./admin/site-ops/permission"
import { emptyRefundIntentBody, prepareRefundIntentBody, reconcileRefundIntentBody } from "./admin/refund-intents/contract"
import { denyNativeRefund, denyWorkflowMutation, guardPayPalOrderCancellation, redactRefundCapabilities } from "./admin/refund-safety"
import { requireOwnCustomer } from "./auth/customer-author"
import { optionalCustomer } from "./store/questions/optional-customer"

const workflowMutationRoutes = [
  "/admin/workflows-executions/:workflow_id/run",
  "/admin/workflows-executions/:workflow_id/steps/success",
  "/admin/workflows-executions/:workflow_id/steps/failure",
]

const authorizeRefundMutation = operatorPolicy([
  { resource: "refund", operation: PolicyOperation.create },
  { resource: "order", operation: PolicyOperation.update },
], "REFUND_OPERATOR_WRITE_IDS", "Managed refund write")

const authorizeRefundRead = operatorPolicy(
  { resource: "refund", operation: PolicyOperation.read }, "REFUND_OPERATOR_READ_IDS", "Managed refund read",
)

const authorizeMerchantRead = operatorPolicy(
  { resource: "store", operation: PolicyOperation.read }, "MERCHANT_OPERATOR_READ_IDS", "Merchant ownership read",
)

export function enforceReviewPayloadLimit(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (exceedsReviewRequestByteLimit(req.headers?.["content-length"])) {
    res.status(413).json({ message: "Review request exceeds the 22 MiB limit" })
    return
  }
  next()
}

export function setPrivateNoStore(_req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("Vary", "Authorization, Cookie")
  next()
}

export async function guardPlatformProductAuditMetadata(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  try {
    const auth = (req as AuthenticatedMedusaRequest).auth_context
    const actorId =
      auth?.actor_type === "user" &&
      typeof auth.actor_id === "string" &&
      typeof auth.auth_identity_id === "string" &&
      auth.auth_identity_id.trim().length > 0 &&
      SAFE_OPERATOR_ID_PATTERN.test(auth.actor_id)
        ? auth.actor_id
        : null
    const candidates = [req.body, (req as unknown as { validatedBody?: unknown }).validatedBody]
    for (const candidate of candidates) {
      const forbiddenReason = findForbiddenProductPayloadReason(candidate, actorId)
      if (forbiddenReason) {
        return next(new MedusaError(MedusaError.Types.FORBIDDEN, forbiddenReason))
      }
    }

    const isPlatformWriter = Boolean(
      actorId && isOperatorInAnyEnv(actorId, ["PLATFORM_ADMIN_WRITE_IDS"])
    )
    if (!isPlatformWriter) {
      const mutatedTargetIds = new Set<string>()
      const publishTargetIds = new Set<string>()
      const deleteTargetIds = new Set<string>()
      const singleId = typeof req.params?.id === "string" ? req.params.id.trim() : ""
      if (singleId) {
        mutatedTargetIds.add(singleId)
        if (typeof req.method === "string" && req.method.toUpperCase() === "DELETE") {
          deleteTargetIds.add(singleId)
        }
      }

      for (const candidate of candidates) {
        if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue
        const rec = candidate as Record<string, unknown>
        const isBatchPayload =
          Array.isArray(rec.create) || Array.isArray(rec.update) || Array.isArray(rec.delete)

        if (!singleId && !isBatchPayload && rec.status === "published") {
          return next(
            new MedusaError(
              MedusaError.Types.FORBIDDEN,
              "Non-platform operators cannot create products directly in published status; submit draft for platform governance audit"
            )
          )
        }
        if (singleId && rec.status === "published") {
          publishTargetIds.add(singleId)
        }
        if (Array.isArray(rec.create)) {
          for (const item of rec.create) {
            if (
              item &&
              typeof item === "object" &&
              !Array.isArray(item) &&
              (item as Record<string, unknown>).status === "published"
            ) {
              return next(
                new MedusaError(
                  MedusaError.Types.FORBIDDEN,
                  "Non-platform operators cannot batch-create products directly in published status; submit drafts for platform governance audit"
                )
              )
            }
          }
        }
        if (Array.isArray(rec.update)) {
          for (const item of rec.update) {
            if (item && typeof item === "object" && !Array.isArray(item)) {
              const itemRec = item as Record<string, unknown>
              const itemId = typeof itemRec.id === "string" ? itemRec.id.trim() : ""
              if (itemId) {
                mutatedTargetIds.add(itemId)
                if (itemRec.status === "published") {
                  publishTargetIds.add(itemId)
                }
              }
            }
          }
        }
        if (Array.isArray(rec.delete)) {
          for (const delItem of rec.delete) {
            const delId = typeof delItem === "string" ? delItem.trim() : ""
            if (delId) {
              mutatedTargetIds.add(delId)
              deleteTargetIds.add(delId)
            }
          }
        }
      }

      if (mutatedTargetIds.size > 0) {
        if (!req.scope || typeof req.scope.resolve !== "function") {
          if (publishTargetIds.size > 0) {
            return next(
              new MedusaError(
                MedusaError.Types.FORBIDDEN,
                "Platform governance audit verification requires an active request container"
              )
            )
          }
          return next()
        }

        const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
        const { data: existingProducts } = await query.graph({
          entity: "product",
          fields: ["id", "metadata"],
          filters: { id: [...mutatedTargetIds] },
        })
        const existingById = new Map<string, { id: string; metadata?: Record<string, unknown> | null }>()
        for (const prod of Array.isArray(existingProducts) ? existingProducts : []) {
          if (prod && typeof prod.id === "string") {
            existingById.set(prod.id, prod)
          }
        }

        for (const targetId of mutatedTargetIds) {
          const prod = existingById.get(targetId)
          if (!prod) {
            if (publishTargetIds.has(targetId)) {
              return next(
                new MedusaError(
                  MedusaError.Types.FORBIDDEN,
                  `Product ${targetId} requires platform governance approval before publishing`
                )
              )
            }
            continue
          }

          const owner = resolveProductMerchant(prod)
          if (owner.merchant_id !== DEFAULT_SELF_MERCHANT.merchant_id) {
            return next(
              new MedusaError(
                MedusaError.Types.FORBIDDEN,
                `Product ${prod.id} belongs to ${owner.merchant_id} and requires platform governance write permission`
              )
            )
          }

          const auditStatus = readProductAuditStatus(
            (prod.metadata ?? null) as Record<string, unknown> | null
          )
          if (deleteTargetIds.has(prod.id) && auditStatus === "pending") {
            return next(
              new MedusaError(
                MedusaError.Types.FORBIDDEN,
                `Product ${prod.id} is pending platform governance audit and cannot be deleted by a merchant operator`
              )
            )
          }
          if (publishTargetIds.has(prod.id) && auditStatus !== "approved") {
            return next(
              new MedusaError(
                MedusaError.Types.FORBIDDEN,
                `Product ${prod.id} has platform_audit_status=${auditStatus} and requires platform governance approval before publishing`
              )
            )
          }
        }
      }
    }
    return next()
  } catch (err) {
    return next(err)
  }
}

export function denyStoreCustomerMetadata(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  const candidates = [req.body, (req as unknown as { validatedBody?: unknown }).validatedBody]
  for (const candidate of candidates) {
    if (
      candidate &&
      typeof candidate === "object" &&
      !Array.isArray(candidate) &&
      Object.prototype.hasOwnProperty.call(candidate, "metadata") &&
      (candidate as Record<string, unknown>).metadata !== undefined &&
      (candidate as Record<string, unknown>).metadata !== null
    ) {
      return next(
        new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Customer profile metadata must be updated via /store/customers/me/profile"
        )
      )
    }
  }
  next()
}

export default defineMiddlewares({
  routes: [
    {
      matcher: /^\/(?:admin|store)(?=\/|$)/i,
      middlewares: [redactRefundCapabilities],
    },
    {
      matcher: "/admin/product-questions",
      methods: ["GET"],
      middlewares: [authenticate("user", ["session", "bearer"]), readProductQuestions],
    },
    {
      matcher: "/admin/product-questions/:id",
      methods: ["POST"],
      middlewares: [authenticate("user", ["session", "bearer"]), moderateProductQuestions],
    },
    {
      matcher: "/admin/site-ops",
      methods: ["GET"],
      middlewares: [authenticate("user", ["session", "bearer"]), readSiteOps],
    },
    {
      matcher: "/admin/site-ops",
      methods: ["POST"],
      middlewares: [authenticate("user", ["session", "bearer"]), writeSiteOps],
    },
    {
      matcher: "/admin/site-ops/:id",
      methods: ["POST", "DELETE"],
      middlewares: [authenticate("user", ["session", "bearer"]), writeSiteOps],
    },
    {
      matcher: "/admin/merchants/ownership",
      methods: ["GET"],
      middlewares: [authenticate("user", ["session", "bearer"]), authorizeMerchantRead],
    },
    {
      matcher: "/admin/operator-session/capabilities",
      methods: ["GET"],
      middlewares: [authenticate("user", ["session", "bearer"]), requireAuthenticatedAdminSession],
    },
    {
      matcher: "/admin/reports/sales",
      methods: ["GET"],
      middlewares: [authenticate("user", ["session", "bearer"]), readSalesReports],
    },
    {
      matcher: "/admin/merchant-workspace/overview",
      methods: ["GET"],
      middlewares: [authenticate("user", ["session", "bearer"]), readMerchantWorkspace],
    },
    {
      matcher: "/admin/merchant-workspace/products/:id/submit-audit",
      methods: ["POST"],
      middlewares: [authenticate("user", ["session", "bearer"]), writeMerchantWorkspace],
    },
    {
      matcher: "/admin/platform/product-audits",
      methods: ["GET"],
      middlewares: [authenticate("user", ["session", "bearer"]), readPlatformGovernance],
    },
    {
      matcher: "/admin/platform/product-audits/:id",
      methods: ["POST"],
      middlewares: [authenticate("user", ["session", "bearer"]), writePlatformGovernance],
    },
    {
      matcher: "/admin/inquiries",
      methods: ["GET"],
      middlewares: [authenticate("user", ["session", "bearer"]), readInquiries, setPrivateNoStore],
    },
    {
      matcher: "/admin/inquiries/:id/quote",
      methods: ["POST"],
      middlewares: [authenticate("user", ["session", "bearer"]), writeInquiries, setPrivateNoStore],
    },
    {
      matcher: "/admin/custom",
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      middlewares: [authenticate("user", ["session", "bearer"]), readPlatformGovernance, setPrivateNoStore],
    },
    ...["/admin/products", "/admin/products/:id", "/admin/products/batch"].map((matcher) => ({
      matcher,
      methods: ["POST" as const],
      middlewares: [authenticate("user", ["session", "bearer"]), guardPlatformProductAuditMetadata],
    })),
    {
      matcher: "/admin/products/:id",
      methods: ["DELETE"],
      middlewares: [authenticate("user", ["session", "bearer"]), guardPlatformProductAuditMetadata],
    },
    ...[
      "/admin/products/import",
      "/admin/products/import/:transaction_id/confirm",
      "/admin/products/imports",
      "/admin/products/imports/:transaction_id/confirm",
    ].map((matcher) => ({
      matcher,
      methods: ["POST" as const],
      middlewares: [authenticate("user", ["session", "bearer"]), writePlatformGovernance],
    })),
    {
      matcher: "/admin/after-sales",
      methods: ["GET"],
      middlewares: [authenticate("user", ["session", "bearer"]), authorizeRefundRead],
    },
    {
      matcher: "/admin/after-sales/:id/transition",
      methods: ["POST"],
      middlewares: [authenticate("user", ["session", "bearer"]), authorizeRefundMutation],
    },
    ...["/admin/member-policy", "/admin/customers/profiles", "/admin/recommendations", "/admin/coupons"].map((matcher) => ({
      matcher,
      methods: ["GET" as const],
      middlewares: [authenticate("user", ["session", "bearer"]), readMembersMarketing],
    })),
    {
      matcher: "/admin/customers/profiles/export",
      methods: ["GET"],
      middlewares: [authenticate("user", ["session", "bearer"]), exportMemberProfiles],
    },
    ...["/admin/member-policy", "/admin/recommendations", "/admin/coupons", "/admin/coupons/:id"].map((matcher) => ({
      matcher,
      methods: ["POST" as const],
      middlewares: [authenticate("user", ["session", "bearer"]), writeMembersMarketing],
    })),
    {
      matcher: "/admin/recommendations/:id",
      methods: ["DELETE"],
      middlewares: [authenticate("user", ["session", "bearer"]), writeMembersMarketing],
    },
    ...["/admin/refund-intents", "/admin/refund-intents/:id"].map((matcher) => ({
      matcher,
      methods: ["GET" as const],
      middlewares: [authenticate("user", ["session", "bearer"]), authorizeRefundRead],
    })),
    {
      matcher: "/admin/refund-intents",
      methods: ["POST"],
      middlewares: [
        authenticate("user", ["session", "bearer"]),
        authorizeRefundMutation,
        validateAndTransformBody(prepareRefundIntentBody),
      ],
    },
    ...["/admin/refund-intents/:id/execute", "/admin/refund-intents/:id/cancel"].map((matcher) => ({
      matcher,
      methods: ["POST" as const],
      middlewares: [authenticate("user", ["session", "bearer"]), authorizeRefundMutation, validateAndTransformBody(emptyRefundIntentBody)],
    })),
    {
      matcher: "/admin/refund-intents/:id/reconcile",
      methods: ["POST"],
      middlewares: [authenticate("user", ["session", "bearer"]), authorizeRefundMutation, validateAndTransformBody(reconcileRefundIntentBody)],
    },
    {
      matcher: "/admin/payments/:id/refund",
      methods: ["POST"],
      middlewares: [denyNativeRefund],
    },
    {
      matcher: "/admin/orders/:id/cancel",
      methods: ["POST"],
      middlewares: [guardPayPalOrderCancellation],
    },
    ...workflowMutationRoutes.map((matcher) => ({
      matcher,
      methods: ["POST" as const],
      middlewares: [denyWorkflowMutation],
    })),
    // The product index declares filterable `status` and `sales_channel_ids`, so
    // the route narrows it to published products in the key's sales channels.
    {
      method: ["POST"],
      matcher: "/store/search",
      middlewares: [
        configureStoreSearch({
          allowed_indexes: {
            product: true,
          },
        }),
      ],
    },
    // Writing a review: a signed-in customer only, and only as themselves.
    {
      matcher: "/store/products/:id/reviews",
      methods: ["POST"],
      bodyParser: { sizeLimit: MAX_REVIEW_REQUEST_BYTES },
      middlewares: [enforceReviewPayloadLimit, authenticate("customer", ["session", "bearer"]), requireOwnCustomer],
    },
    {
      matcher: "/store/orders/:id/tracking",
      methods: ["GET"],
      middlewares: [authenticate("customer", ["session", "bearer"]), requireOwnCustomer],
    },
    {
      matcher: "/store/orders/:id/confirm-delivery",
      methods: ["POST"],
      middlewares: [authenticate("customer", ["session", "bearer"]), requireOwnCustomer],
    },
    {
      matcher: "/store/orders/:id/after-sales",
      methods: ["GET", "POST"],
      middlewares: [authenticate("customer", ["session", "bearer"]), requireOwnCustomer],
    },
    {
      matcher: "/store/customers",
      methods: ["POST"],
      middlewares: [denyStoreCustomerMetadata],
    },
    {
      matcher: "/store/customers/me",
      methods: ["POST"],
      middlewares: [denyStoreCustomerMetadata],
    },
    {
      matcher: "/store/customers/me/profile",
      methods: ["GET", "POST"],
      middlewares: [authenticate("customer", ["session", "bearer"]), requireOwnCustomer],
    },
    {
      matcher: "/store/coupons/redeem",
      methods: ["POST"],
      middlewares: [authenticate("customer", ["session", "bearer"]), requireOwnCustomer],
    },
    {
      matcher: "/store/recommendations",
      methods: ["GET"],
      middlewares: [optionalCustomer],
    },
    // Product questions: signed-in customers and guests alike.
    {
      matcher: "/store/questions",
      methods: ["POST"],
      middlewares: [optionalCustomer],
    },
  ],
})
