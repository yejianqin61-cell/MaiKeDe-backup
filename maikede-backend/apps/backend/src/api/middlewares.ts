import { authenticate, configureStoreSearch, defineMiddlewares } from "@medusajs/framework/http"
import { denyNativeRefund, denyWorkflowMutation, guardPayPalOrderCancellation } from "./admin/refund-safety"
import { requireOwnCustomer } from "./auth/customer-author"
import { optionalCustomer } from "./store/questions/optional-customer"

const workflowMutationRoutes = [
  "/admin/workflows-executions/:workflow_id/run",
  "/admin/workflows-executions/:workflow_id/steps/success",
  "/admin/workflows-executions/:workflow_id/steps/failure",
]

export default defineMiddlewares({
  routes: [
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
