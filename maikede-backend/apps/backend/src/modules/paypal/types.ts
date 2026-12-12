export type PayPalEnvironment = "sandbox" | "live"

/**
 * Options accepted by the PayPal payment provider (backend-03,
 * docs/tasks/phase-a/backend-03-paypal-sandbox.md). All production values come
 * from environment variables via medusa-config.ts:
 *
 *   PAYPAL_CLIENT_ID     OAuth client id of the Sandbox app from developer.paypal.com
 *   PAYPAL_CLIENT_SECRET OAuth client secret of the same app
 *   PAYPAL_ENVIRONMENT   "sandbox" (default) or "live"
 *   PAYPAL_RETURN_URL    optional storefront URL PayPal redirects back to after approval
 *   PAYPAL_CANCEL_URL    optional storefront URL PayPal redirects back to on cancel
 *
 * Missing credentials are allowed at startup (sandbox pre-integration): the
 * provider degrades safely by failing only the sessions created against it.
 */
export interface PayPalProviderOptions {
  client_id?: string
  client_secret?: string
  refund_guard_secret?: string
  environment?: PayPalEnvironment | string
  return_url?: string
  cancel_url?: string
  request_timeout_ms?: number
  /**
   * Overridable fetch implementation. Unit tests inject a mock here so no
   * real HTTP call is ever made; production always uses the global fetch.
   */
  fetch_impl?: typeof fetch
}
