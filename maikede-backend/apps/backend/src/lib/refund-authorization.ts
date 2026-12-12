import { createHmac, timingSafeEqual } from "node:crypto"
import { MedusaError } from "@medusajs/framework/utils"

export type RefundAuthorizationTarget = {
  capture_id: string
  amount: string
  currency_code: string
  environment: "sandbox" | "live"
}

type RefundAuthorizationClaims = {
  intent_id: string
  expires_at: number
}

type RefundAuthorization = RefundAuthorizationTarget & RefundAuthorizationClaims

const maxLifetimeMs = 300_000
const intentPattern = /^rfi_[A-Za-z0-9_-]{1,80}$/
const tokenPattern = /^rf1\.(rfi_[A-Za-z0-9_-]{1,80})\.([1-9][0-9]{0,15})\.([a-f0-9]{64})$/

function invalidAuthorization(): never {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Invalid or expired refund authorization.")
}

export function assertRefundGuardSecret(secret: unknown): asserts secret is string {
  if (typeof secret !== "string" || !secret.trim()) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Refund guard secret configuration is missing or invalid.")
  }
  const size = Buffer.byteLength(secret, "utf8")
  if (size < 32 || size > 4096) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Refund guard secret configuration is missing or invalid.")
  }
}

function validateAuthorization(params: RefundAuthorization, now: number, allowExpiredForRead: boolean): void {
  const { intent_id, capture_id, amount, currency_code, environment, expires_at } = params
  if (
    typeof intent_id !== "string" || !intentPattern.test(intent_id) ||
    typeof capture_id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(capture_id) ||
    typeof amount !== "string" || !/^(?:0|[1-9][0-9]{0,15})\.[0-9]{2}$/.test(amount) || amount === "0.00" ||
    (currency_code !== "usd" && currency_code !== "eur") ||
    (environment !== "sandbox" && environment !== "live") ||
    !Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(expires_at) || expires_at <= 0 ||
    expires_at - now > maxLifetimeMs || (!allowExpiredForRead && expires_at <= now)
  ) {
    invalidAuthorization()
  }
}

function authorizationMac(params: RefundAuthorization, secret: string): Buffer {
  const { intent_id, capture_id, amount, currency_code, environment, expires_at } = params
  return createHmac("sha256", secret)
    .update(JSON.stringify(["maikede-refund-v1", intent_id, capture_id, amount, currency_code, environment, expires_at]))
    .digest()
}

export function signRefundAuthorization(params: RefundAuthorization, secret: unknown, now = Date.now()): string {
  assertRefundGuardSecret(secret)
  validateAuthorization(params, now, false)
  return `rf1.${params.intent_id}.${params.expires_at}.${authorizationMac(params, secret).toString("hex")}`
}

export function verifyRefundAuthorization(
  token: unknown,
  target: RefundAuthorizationTarget & Partial<RefundAuthorizationClaims>,
  secret: unknown,
  { now = Date.now(), allowExpiredForRead = false } = {},
): RefundAuthorizationClaims {
  assertRefundGuardSecret(secret)
  const parts = typeof token === "string" && token.length <= 255 ? tokenPattern.exec(token) : null
  if (!parts) invalidAuthorization()
  const [, intent_id, expiry, mac] = parts
  const expires_at = Number(expiry)
  if ((target.intent_id !== undefined && target.intent_id !== intent_id) ||
    (target.expires_at !== undefined && target.expires_at !== expires_at)) {
    invalidAuthorization()
  }
  const params = { ...target, intent_id, expires_at }
  validateAuthorization(params, now, allowExpiredForRead === true)
  if (!timingSafeEqual(authorizationMac(params, secret), Buffer.from(mac, "hex"))) {
    invalidAuthorization()
  }
  return { intent_id, expires_at }
}
