import { join } from "node:path"
import { loadEnv, defineConfig } from '@medusajs/framework/utils'

const isolated = process.env.NODE_ENV === "test" && process.env.MAIKEDE_TEST_ISOLATED === "1"
if (!isolated) {
  loadEnv(process.env.NODE_ENV || "development", process.cwd())
}

const fixtureMediaRoot = isolated ? process.env.MAIKEDE_TEST_MEDIA_ROOT : undefined
const mediaOptions = fixtureMediaRoot ? {
  upload_dir: join(fixtureMediaRoot, "public"),
  private_upload_dir: join(fixtureMediaRoot, "private"),
} : { private_upload_dir: join(process.cwd(), ".private-files") }
const useLocalMedia = Boolean(fixtureMediaRoot) || process.env.EXECUTION_CONTEXT !== "medusa-cloud"
const configuredRedisUrl = typeof process.env.REDIS_URL === "string" ? process.env.REDIS_URL.trim() : ""
const enableDistributedRedis = !isolated && process.env.MAIKEDE_ENABLE_REDIS === "true"
if (enableDistributedRedis) {
  if (!configuredRedisUrl || /[\u0000-\u001f\u007f-\u009f\s]/.test(configuredRedisUrl)) {
    throw new Error(
      "MAIKEDE_ENABLE_REDIS=true requires a non-empty REDIS_URL without whitespace or control characters"
    )
  }
  let parsedRedisUrl: URL
  try {
    parsedRedisUrl = new URL(configuredRedisUrl)
  } catch {
    throw new Error("MAIKEDE_ENABLE_REDIS=true requires a valid REDIS_URL")
  }
  if (
    (parsedRedisUrl.protocol !== "redis:" && parsedRedisUrl.protocol !== "rediss:") ||
    !parsedRedisUrl.hostname
  ) {
    throw new Error("MAIKEDE_ENABLE_REDIS=true requires REDIS_URL with redis:// or rediss:// protocol")
  }
}

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    ...(enableDistributedRedis ? { redisUrl: configuredRedisUrl } : {}),
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
    }
  },
  modules: [
    ...(enableDistributedRedis
      ? [
          {
            resolve: "@medusajs/medusa/cache-redis",
            options: { redisUrl: configuredRedisUrl },
          },
          {
            resolve: "@medusajs/medusa/event-bus-redis",
            options: { redisUrl: configuredRedisUrl },
          },
          {
            resolve: "@medusajs/medusa/locking",
            options: {
              providers: [
                {
                  resolve: "@medusajs/medusa/locking-redis",
                  id: "locking-redis",
                  is_default: true,
                  options: { redisUrl: configuredRedisUrl },
                },
              ],
            },
          },
          {
            resolve: "@medusajs/medusa/workflow-engine-redis",
            options: { redis: { redisUrl: configuredRedisUrl } },
          },
        ]
      : []),
    ...(useLocalMedia ? [{
      resolve: "@medusajs/medusa/file",
      options: { providers: [{ resolve: "@medusajs/medusa/file-local", id: "local", options: mediaOptions }] },
    }] : []),
    { resolve: './src/modules/inquiry' },
    { resolve: './src/modules/refund-safety' },
    { resolve: './src/modules/after-sales' },
    { resolve: './src/modules/member-marketing' },
    { resolve: './src/modules/site-ops' },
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
