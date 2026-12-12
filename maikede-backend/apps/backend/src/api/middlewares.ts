import { authenticate, configureStoreSearch, defineMiddlewares, validateAndTransformBody } from "@medusajs/framework/http"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, PolicyOperation } from "@medusajs/framework/utils"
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
