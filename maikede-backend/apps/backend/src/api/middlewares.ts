import { authenticate, authorize, configureStoreSearch, defineMiddlewares, validateAndTransformBody } from "@medusajs/framework/http"
import type { AuthenticatedMedusaRequest, MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, PolicyOperation } from "@medusajs/framework/utils"
import { moderateProductQuestions, readProductQuestions } from "./admin/product-questions/permission"
import { emptyRefundIntentBody, prepareRefundIntentBody, reconcileRefundIntentBody } from "./admin/refund-intents/contract"
import { denyNativeRefund, denyWorkflowMutation, guardPayPalOrderCancellation, redactRefundCapabilities } from "./admin/refund-safety"
import { requireOwnCustomer } from "./auth/customer-author"
import { optionalCustomer } from "./store/questions/optional-customer"

const workflowMutationRoutes = [
  "/admin/workflows-executions/:workflow_id/run",
  "/admin/workflows-executions/:workflow_id/steps/success",
  "/admin/workflows-executions/:workflow_id/steps/failure",
]

const refundMutationPolicies = authorize([
  { resource: "refund", operation: PolicyOperation.create },
  { resource: "order", operation: PolicyOperation.update },
])

function authenticatedRefundPolicy(policy: ReturnType<typeof authorize>) {
  return (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const request = req as AuthenticatedMedusaRequest
    const auth = request.auth_context
    if (auth?.actor_type !== "user" || !auth.actor_id || !auth.auth_identity_id) {
      return next(new MedusaError(MedusaError.Types.UNAUTHORIZED, "Managed refunds require an authenticated admin user."))
    }
    return policy(request, res, next)
  }
}

const authorizeRefundMutation = authenticatedRefundPolicy(refundMutationPolicies)
const authorizeRefundRead = authenticatedRefundPolicy(authorize([{ resource: "refund", operation: PolicyOperation.read }]))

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
      middlewares: [authenticate("customer", ["session", "bearer"]), requireOwnCustomer],
    },
    // Product questions: signed-in customers and guests alike.
    {
      matcher: "/store/questions",
      methods: ["POST"],
      middlewares: [optionalCustomer],
    },
  ],
})
