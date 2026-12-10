import { createHash } from "node:crypto"
import type { EntityManager } from "@medusajs/framework/mikro-orm/postgresql"
import type { Context } from "@medusajs/framework/types"
import { InjectTransactionManager, MedusaContext, MedusaError, MedusaService } from "@medusajs/framework/utils"
import RefundBudget from "./models/refund-budget"
import RefundIntent from "./models/refund-intent"

export type PrepareRefundInput = {
  payment_id: string
  capture_id: string
  currency_code: "usd" | "eur"
  environment: "sandbox" | "live"
  captured_minor: string
  native_refund_count: number
  business_key: string
  amount_minor: string
  note?: string
  created_by?: string
}

type Budget = Pick<PrepareRefundInput, "payment_id" | "capture_id" | "currency_code" | "environment" | "captured_minor"> & {
  id: string
  settled_minor: string
  active_intent_id: string | null
}

const paymentPattern = /^pay_[A-Za-z0-9_-]{1,128}$/
const capturePattern = /^[A-Za-z0-9_-]{1,128}$/
const keyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const positiveMinorPattern = /^[1-9][0-9]{0,17}$/
const totalMinorPattern = /^(?:0|[1-9][0-9]{0,17})$/

function conflict(message: string): never {
  throw new MedusaError(MedusaError.Types.CONFLICT, message)
}

function invalid(message: string): never {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
}

function matches(value: unknown, pattern: RegExp): value is string {
  return typeof value === "string" && pattern.test(value)
}

function stableId(prefix: string, ...keys: string[]): string {
  return `${prefix}_${createHash("sha256").update(JSON.stringify(keys)).digest("hex").slice(0, 40)}`
}

function transaction(context: Context<EntityManager>) {
  const trx = context.transactionManager?.getTransactionContext()
  if (!trx) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Refund reservations require a PostgreSQL transaction.")
  }
  return trx
}

class RefundSafetyModuleService extends MedusaService({ RefundBudget, RefundIntent }) {
  async read(id: string) {
    if (!matches(id, /^rfi_[a-f0-9]{40}$/)) invalid("Invalid refund intent identifier.")
    return this.retrieveRefundIntent(id)
  }

  @InjectTransactionManager()
  async prepare(input: PrepareRefundInput, @MedusaContext() context: Context<EntityManager> = {}) {
    if (!input || !matches(input.payment_id, paymentPattern) || !matches(input.capture_id, capturePattern) ||
      !matches(input.business_key, keyPattern) || !matches(input.captured_minor, positiveMinorPattern) ||
      !matches(input.amount_minor, positiveMinorPattern) || !Number.isSafeInteger(input.native_refund_count) || input.native_refund_count < 0 ||
      (input.currency_code !== "usd" && input.currency_code !== "eur") ||
      (input.environment !== "sandbox" && input.environment !== "live") ||
      (input.created_by !== undefined && !matches(input.created_by, /^[A-Za-z0-9_-]{1,128}$/)) ||
      (input.note !== undefined && (typeof input.note !== "string" || input.note.length > 500 || input.note.includes("\u0000")))) {
      invalid("Invalid refund reservation input.")
    }

    const trx = transaction(context)
    await trx.raw("SET LOCAL lock_timeout = '3s'")
    const { payment_id, capture_id, captured_minor, currency_code, environment, amount_minor } = input
    const business_key = input.business_key.toLowerCase()
    const budgetId = stableId("rfb", payment_id)
    const intentId = stableId("rfi", payment_id, business_key)
    const inserted = await trx("refund_budget").insert({ id: budgetId, payment_id, capture_id, captured_minor, currency_code, environment })
      .onConflict().ignore().returning("id")
    const budget: Budget | undefined = await trx("refund_budget").where({ payment_id }).whereNull("deleted_at").forUpdate().first()
    if (!budget || budget.id !== budgetId || budget.capture_id !== capture_id || budget.captured_minor !== captured_minor ||
      budget.currency_code !== currency_code || budget.environment !== environment || !matches(budget.settled_minor, totalMinorPattern)) {
      conflict("Refund budget does not match the verified payment.")
    }
    if (inserted.length === 1 && input.native_refund_count !== 0) {
      conflict("Existing native refunds require manual reconciliation before creating a refund budget.")
    }

    const existing = await trx("refund_intent").where({ payment_id, business_key }).first()
    if (existing) {
      if (existing.deleted_at || existing.id !== intentId || existing.amount_minor !== amount_minor) {
        conflict("Refund business key already belongs to a different reservation.")
      }
      return existing
    }
    if (budget.active_intent_id) conflict("Another refund intent still reserves this payment.")
    if (BigInt(budget.settled_minor) + BigInt(amount_minor) > BigInt(captured_minor)) {
      conflict("Refund amount exceeds the remaining captured balance.")
    }

    const [intent] = await trx("refund_intent").insert({
      id: intentId, payment_id, capture_id, amount_minor, currency_code, environment, business_key,
      created_by: input.created_by ?? null, note: input.note ?? null,
    }).returning("*")
    await trx("refund_budget").where({ id: budgetId }).update({ active_intent_id: intentId, updated_at: trx.fn.now() })
    return intent
  }
}

export default RefundSafetyModuleService
