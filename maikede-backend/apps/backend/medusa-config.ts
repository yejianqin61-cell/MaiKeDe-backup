import { loadEnv, defineConfig } from '@medusajs/framework/utils'

if (!(process.env.NODE_ENV === "test" && process.env.MAIKEDE_TEST_ISOLATED === "1")) {
  loadEnv(process.env.NODE_ENV || "development", process.cwd())
}

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
    }
  },
  modules: [
    { resolve: './src/modules/inquiry' },
    { resolve: './src/modules/refund-safety' },
    // R-4 reviews and Q&A (docs/tasks/phase-b2/r4-reviews-backend.md).
    { resolve: './src/modules/review' },
    {
      // backend-03 (docs/tasks/phase-a/backend-03-paypal-sandbox.md):
      // PayPal Sandbox payment provider. The id registered in the payment
      // module is `pp_paypal_sandbox` (pp_{identifier}_{id}). Credentials are
      // env-var placeholders only — without them the backend still boots and
      // pp_system_default keeps working; only sessions created against
      // pp_paypal_sandbox fail with a clear "not configured" error.
      resolve: '@medusajs/medusa/payment',
      options: {
        providers: [
          {
            resolve: './src/modules/paypal',
            id: 'sandbox',
            options: {
              client_id: process.env.PAYPAL_CLIENT_ID,
              client_secret: process.env.PAYPAL_CLIENT_SECRET,
              refund_guard_secret: process.env.REFUND_GUARD_SECRET,
              environment: process.env.PAYPAL_ENVIRONMENT ?? 'sandbox',
              return_url: process.env.PAYPAL_RETURN_URL,
              cancel_url: process.env.PAYPAL_CANCEL_URL,
            },
          },
        ],
      },
    },
  ],
})
