import { createHash, randomUUID } from "node:crypto"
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

export type RefundIntentRecord = Pick<PrepareRefundInput, "payment_id" | "business_key" | "capture_id" | "amount_minor" | "currency_code" | "environment"> & {
  id: string
  status: "prepared" | "dispatching" | "unknown" | "succeeded" | "cancelled"
  attempt_id: string | null
  dispatch_expires_at: Date | null
  external_refund_id: string | null
  note: string | null
  created_by: string | null
  created_at: Date
  updated_at: Date
  deleted_at: Date | null
}

const intentPattern = /^rfi_[a-f0-9]{40}$/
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

async function lockIntent(context: Context<EntityManager>, id: string) {
  if (!matches(id, intentPattern)) invalid("Invalid refund intent identifier.")
  const trx = transaction(context)
  await trx.raw("SET LOCAL lock_timeout = '3s'")
  const locator = await trx("refund_intent").where({ id }).whereNull("deleted_at").select("payment_id").first()
  if (!locator) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Refund intent was not found.")
  const budget: Budget | undefined = await trx("refund_budget").where({ payment_id: locator.payment_id }).whereNull("deleted_at").forUpdate().first()
  const intent: RefundIntentRecord | undefined = await trx("refund_intent").where({ id, payment_id: locator.payment_id }).whereNull("deleted_at").first()
  if (!budget || !intent || budget.capture_id !== intent.capture_id || budget.environment !== intent.environment || budget.currency_code !== intent.currency_code) {
    conflict("Refund intent no longer matches its payment budget.")
  }
  return { trx, budget, intent }
}

type RefundTransaction = ReturnType<typeof transaction>
type IntentTransition = Pick<RefundIntentRecord, "status"> & Partial<Pick<RefundIntentRecord, "external_refund_id">>

function requireActive(budget: Budget, intent: RefundIntentRecord): void {
  if (budget.active_intent_id !== intent.id) conflict("Refund intent does not hold the active reservation.")
}

async function transition(trx: RefundTransaction, intent: RefundIntentRecord, patch: IntentTransition): Promise<RefundIntentRecord> {
  const [updated]: RefundIntentRecord[] = await trx("refund_intent").where({ id: intent.id, status: intent.status }).whereNull("deleted_at")
    .update({ ...patch, updated_at: trx.fn.now() }).returning("*")
  if (!updated) conflict("Refund intent changed before it could be updated.")
  return updated
}

async function releaseBudget(trx: RefundTransaction, budget: Budget, intent: RefundIntentRecord, settled_minor = budget.settled_minor): Promise<void> {
  const changed: number = await trx("refund_budget").where({ id: budget.id, active_intent_id: intent.id }).whereNull("deleted_at")
    .update({ active_intent_id: null, settled_minor, updated_at: trx.fn.now() })
  if (changed !== 1) conflict("Refund reservation changed before it could be released.")
}

function requireAttempt(intent: RefundIntentRecord, attemptId: string): void {
  if (intent.attempt_id !== attemptId || !intent.dispatch_expires_at) conflict("Refund evidence does not match the active attempt.")
}

export type FinishRefundInput = {
  id: string
  attempt_id: string
  external_refund_id: string
}

class RefundSafetyModuleService extends MedusaService({ RefundBudget, RefundIntent }) {
  async read(id: string) {
    if (!matches(id, intentPattern)) invalid("Invalid refund intent identifier.")
    return this.retrieveRefundIntent(id)
  }

  async claim(id: string): Promise<{ claimed: boolean; intent: RefundIntentRecord }> {
    return this.claim_(id)
  }

  @InjectTransactionManager()
  protected async claim_(id: string, @MedusaContext() context: Context<EntityManager> = {}): Promise<{ claimed: boolean; intent: RefundIntentRecord }> {
    const { trx, budget, intent } = await lockIntent(context, id)
    if (intent.status !== "prepared") return { claimed: false, intent }
    if (budget.active_intent_id !== intent.id || intent.attempt_id !== null || intent.dispatch_expires_at !== null) {
      conflict("Refund intent has no valid first dispatch reservation.")
    }
    const [updated]: RefundIntentRecord[] = await trx("refund_intent").where({ id, status: "prepared" }).update({
      status: "dispatching",
      attempt_id: randomUUID(),
      dispatch_expires_at: trx.raw("date_trunc('milliseconds', clock_timestamp()) + interval '5 minutes'"),
      updated_at: trx.fn.now(),
    }).returning("*")
    if (!updated) conflict("Refund intent was no longer available for dispatch.")
    return { claimed: true, intent: updated }
  }

  async markUnknown(id: string, attemptId: string): Promise<RefundIntentRecord> {
    return this.markUnknown_(id, attemptId)
  }

  @InjectTransactionManager()
  protected async markUnknown_(id: string, attemptId: string, @MedusaContext() context: Context<EntityManager> = {}): Promise<RefundIntentRecord> {
    if (!matches(attemptId, keyPattern)) invalid("Invalid refund attempt identifier.")
    const { trx, budget, intent } = await lockIntent(context, id)
    requireAttempt(intent, attemptId)
    if (intent.status === "succeeded") return intent
    requireActive(budget, intent)
    if (intent.status === "unknown") return intent
    if (intent.status !== "dispatching") conflict("Only a dispatched refund can become unknown.")
    return transition(trx, intent, { status: "unknown" })
  }

  async bindVerifiedEvidence(input: FinishRefundInput): Promise<RefundIntentRecord> {
    return this.bindVerifiedEvidence_(input)
  }

  @InjectTransactionManager()
  protected async bindVerifiedEvidence_(input: FinishRefundInput, @MedusaContext() context: Context<EntityManager> = {}): Promise<RefundIntentRecord> {
    if (!input || !matches(input.attempt_id, keyPattern) || !matches(input.external_refund_id, capturePattern)) {
      invalid("Invalid verified refund evidence.")
    }
    const { trx, budget, intent } = await lockIntent(context, input.id)
    requireAttempt(intent, input.attempt_id)
    if (intent.status === "succeeded" && intent.external_refund_id === input.external_refund_id) return intent
    requireActive(budget, intent)
    if (intent.status !== "unknown" || (intent.external_refund_id !== null && intent.external_refund_id !== input.external_refund_id)) {
      conflict("Refund intent already has different evidence or is not ready for reconciliation.")
    }
    if (intent.external_refund_id !== null) return intent
    try {
      return await transition(trx, intent, { status: "unknown", external_refund_id: input.external_refund_id })
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "23505") {
        conflict("This gateway refund identifier already belongs to another intent.")
      }
      throw error
    }
  }

  async finish(input: FinishRefundInput): Promise<RefundIntentRecord> {
    return this.finish_(input)
  }

  @InjectTransactionManager()
  protected async finish_(input: FinishRefundInput, @MedusaContext() context: Context<EntityManager> = {}): Promise<RefundIntentRecord> {
    if (!input || !matches(input.attempt_id, keyPattern) || !matches(input.external_refund_id, capturePattern)) {
      invalid("Invalid verified refund evidence.")
    }
    const { trx, budget, intent } = await lockIntent(context, input.id)
    requireAttempt(intent, input.attempt_id)
    if (intent.status === "succeeded") {
      if (intent.external_refund_id !== input.external_refund_id) conflict("Refund was already settled with different evidence.")
      return intent
    }
    requireActive(budget, intent)
    if ((intent.status !== "dispatching" && intent.status !== "unknown") ||
      (intent.external_refund_id !== null && intent.external_refund_id !== input.external_refund_id) ||
      !matches(intent.amount_minor, positiveMinorPattern) || !matches(budget.captured_minor, positiveMinorPattern) || !matches(budget.settled_minor, totalMinorPattern)) {
      conflict("Refund intent cannot be settled in its current state.")
    }
    const settled = BigInt(budget.settled_minor) + BigInt(intent.amount_minor)
    if (settled > BigInt(budget.captured_minor)) conflict("Verified refund exceeds the captured amount.")
    let updated: RefundIntentRecord
    try {
      updated = await transition(trx, intent, { status: "succeeded", external_refund_id: input.external_refund_id })
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "23505") {
        conflict("This gateway refund identifier already belongs to another intent.")
      }
      throw error
    }
    await releaseBudget(trx, budget, intent, settled.toString())
    return updated
  }

  async cancel(id: string): Promise<RefundIntentRecord> {
    return this.cancel_(id)
  }

  @InjectTransactionManager()
  protected async cancel_(id: string, @MedusaContext() context: Context<EntityManager> = {}): Promise<RefundIntentRecord> {
    const { trx, budget, intent } = await lockIntent(context, id)
    if (intent.status === "cancelled") return intent
    requireActive(budget, intent)
    if (intent.status !== "prepared" || intent.attempt_id !== null || intent.dispatch_expires_at !== null) {
      conflict("Only an unclaimed refund reservation can be cancelled.")
    }
    const updated = await transition(trx, intent, { status: "cancelled" })
    await releaseBudget(trx, budget, intent)
    return updated
  }

  async prepare(input: PrepareRefundInput): Promise<RefundIntentRecord> {
    return this.prepare_(input)
  }

  @InjectTransactionManager()
  protected async prepare_(input: PrepareRefundInput, @MedusaContext() context: Context<EntityManager> = {}): Promise<RefundIntentRecord> {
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
