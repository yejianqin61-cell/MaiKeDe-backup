import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { requestCustomerId } from "../../../auth/customer-author"
import {
  CouponCartLine,
  CouponRuleLike,
  evaluateCouponApplication,
  normalizeCouponCode,
} from "../../../../lib/coupon-engine"
import { UUID_KEY_PATTERN } from "../../../../lib/after-sales-contract"
import { MEMBER_MARKETING_MODULE } from "../../../../modules/member-marketing"
import type MemberMarketingModuleService from "../../../../modules/member-marketing/service"

const couponQueues = new Map<string, Promise<void>>()

async function withSingleLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const previous = couponQueues.get(lockKey) ?? Promise.resolve()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const queued = previous.then(() => gate, () => gate)
  couponQueues.set(lockKey, queued)
  await previous.catch(() => undefined)
  try {
    return await task()
  } finally {
    release()
    if (couponQueues.get(lockKey) === queued) {
      couponQueues.delete(lockKey)
    }
  }
}

async function withSerializedCouponClaim<T>(
  code: string,
  customerId: string,
  task: () => Promise<T>
): Promise<T> {
  const [firstKey, secondKey] = [`coupon:${code}`, `customer:${customerId}`].sort()
  return withSingleLock(firstKey, () => withSingleLock(secondKey, task))
}

function canonicalizeCartSnapshot(lines: unknown): Array<{
  line_item_id: string
  quantity: number
  gross_line_minor: number
}> | null {
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 100) return null
  const seen = new Set<string>()
  const snapshot: Array<{ line_item_id: string; quantity: number; gross_line_minor: number }> = []
  for (let i = 0; i < lines.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(lines, i)) return null
    const line = lines[i]
    if (!isPlainRecord(line)) return null
    for (const k of Object.keys(line)) {
      if (k !== "line_item_id" && k !== "quantity" && k !== "unit_price_minor") return null
    }
    const id = typeof line.line_item_id === "string" ? line.line_item_id.trim() : ""
    const qty = line.quantity
    const price = line.unit_price_minor
    if (
      !id ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
      seen.has(id) ||
      typeof qty !== "number" ||
      !Number.isSafeInteger(qty) ||
      qty < 1 ||
      qty > 10_000 ||
      typeof price !== "number" ||
      !Number.isSafeInteger(price) ||
      price < 0 ||
      price > 50_000_000
    ) {
      return null
    }
    seen.add(id)
    snapshot.push({ line_item_id: id, quantity: qty, gross_line_minor: qty * price })
  }
  return snapshot.sort((a, b) => a.line_item_id.localeCompare(b.line_item_id))
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("Vary", "Authorization, Cookie")
  const customerId = requestCustomerId(req)
  const body = req.body
  if (!isPlainRecord(body)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Redemption payload must be an object")
  }
  const allowed = new Set([
    "code",
    "business_key",
    "currency_code",
    "lines",
    "applied_coupon_count",
    "dry_run",
  ])
  for (const k of Object.keys(body)) {
    if (!allowed.has(k)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unexpected field: ${k}`)
    }
  }

  const code = normalizeCouponCode(body.code)
  if (!code) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid coupon code")
  }
  if (body.dry_run !== undefined && typeof body.dry_run !== "boolean") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "dry_run must be a boolean")
  }
  const dryRun = body.dry_run === true
  const rawKey = typeof body.business_key === "string" ? body.business_key.trim().toLowerCase() : ""
  if (!dryRun && !UUID_KEY_PATTERN.test(rawKey)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "business_key UUID is required for redemption")
  }
  const currency = body.currency_code
  if (currency !== "usd" && currency !== "eur") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "currency_code must be usd or eur")
  }
  const appliedCount =
    body.applied_coupon_count === undefined ? 0 : body.applied_coupon_count
  if (typeof appliedCount !== "number" || !Number.isSafeInteger(appliedCount) || appliedCount < 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid applied_coupon_count")
  }
  if (!Array.isArray(body.lines)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "lines must be an array")
  }
  const cartSnapshot = canonicalizeCartSnapshot(body.lines)
  if (!cartSnapshot) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid cart line item")
  }

  await withSerializedCouponClaim(code, customerId, async () => {
    const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)

    if (!dryRun) {
      const existingByKey = await service.listCouponRedemptions(
        { customer_id: customerId, business_key: rawKey },
        { take: 1 }
      )
      if (existingByKey[0]) {
        const prev = existingByKey[0] as unknown as {
          coupon_code: string
          currency_code: string
          line_allocations?: Array<{
            line_item_id: string
            quantity: number
            gross_line_minor: number
          }>
        }
        const prevSnapshot = Array.isArray(prev.line_allocations)
          ? [...prev.line_allocations]
              .map((it) => ({
                line_item_id: it.line_item_id,
                quantity: it.quantity,
                gross_line_minor: it.gross_line_minor,
              }))
              .sort((a, b) => a.line_item_id.localeCompare(b.line_item_id))
          : []
        if (
          appliedCount > 0 ||
          prev.coupon_code !== code ||
          prev.currency_code !== currency ||
          JSON.stringify(prevSnapshot) !== JSON.stringify(cartSnapshot)
        ) {
          throw new MedusaError(
            MedusaError.Types.CONFLICT,
            "business_key already belongs to a different coupon redemption"
          )
        }
        res.status(200).json({
          redemption: existingByKey[0],
          idempotent: true,
        })
        return
      }
    }

    const [couponRaw] = await service.listCouponRules({ code }, { take: 1 })
    if (!couponRaw) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Coupon code not found")
    }
    const coupon = couponRaw as unknown as CouponRuleLike

    const [priorRedemptions, priorOrdersResp] = await Promise.all([
      service.listCouponRedemptions(
        { coupon_id: coupon.id, customer_id: customerId },
        { take: 1 }
      ),
      req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "order",
        fields: ["id", "status", "canceled_at"],
        filters: { customer_id: customerId },
      }),
    ])

    const priorNonCanceledOrders = (
      Array.isArray(priorOrdersResp.data) ? priorOrdersResp.data : []
    ).filter((ord: any) => ord && ord.status !== "canceled" && !ord.canceled_at).length

    const evaluated = evaluateCouponApplication({
      coupon,
      currency_code: currency,
      lines: body.lines as CouponCartLine[],
      appliedCouponCount: appliedCount,
      customerId,
      priorNonCanceledOrderCount: priorNonCanceledOrders,
      alreadyRedeemedByCustomer: priorRedemptions.length > 0,
    })

    if (!evaluated.applicable) {
      const conflictReasons = new Set([
        "budget_exhausted",
        "already_redeemed_by_customer",
        "not_new_customer",
        "stacking_not_allowed",
        "expired",
        "not_started",
        "coupon_inactive",
      ])
      const errType = conflictReasons.has(evaluated.reason)
        ? MedusaError.Types.CONFLICT
        : MedusaError.Types.INVALID_DATA
      throw new MedusaError(errType, evaluated.message)
    }

    if (dryRun) {
      res.status(200).json({ evaluation: evaluated })
      return
    }

    const updatedCount = coupon.redeemed_count + 1
    await service.updateCouponRules({
      id: coupon.id,
      redeemed_count: updatedCount,
    } as never)

    let redemption: unknown
    try {
      redemption = await service.createCouponRedemptions({
        coupon_id: coupon.id,
        coupon_code: coupon.code,
        customer_id: customerId,
        business_key: rawKey,
        order_reference: null,
        subtotal_minor: evaluated.subtotal_minor,
        discount_minor: evaluated.discount_minor,
        currency_code: currency,
        line_allocations: evaluated.line_allocations,
      } as never)
    } catch (error) {
      await service
        .updateCouponRules({
          id: coupon.id,
          redeemed_count: coupon.redeemed_count,
        } as never)
        .catch(() => undefined)
      throw error
    }

    res.status(201).json({
      redemption,
      evaluation: evaluated,
    })
  })
}
