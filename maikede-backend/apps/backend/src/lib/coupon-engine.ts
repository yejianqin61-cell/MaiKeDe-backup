import { parseIsoTimestamp } from "./site-ops-contract"

export const COUPON_KINDS = ["threshold_fixed", "percentage", "new_customer"] as const
export type CouponKind = (typeof COUPON_KINDS)[number]

export const COUPON_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,31}$/

export type CouponRuleLike = {
  id: string
  code: string
  kind: CouponKind
  currency_code: "usd" | "eur" | null
  min_subtotal_minor: number
  value_minor: number
  percentage_bps: number
  max_discount_minor: number | null
  total_limit: number
  redeemed_count: number
  starts_at: Date | string | null
  ends_at: Date | string | null
  is_active: boolean
}

export type CouponCartLine = {
  line_item_id: string
  quantity: number
  unit_price_minor: number
}

export type CouponAllocationLine = {
  line_item_id: string
  quantity: number
  gross_line_minor: number
  discount_share_minor: number
  net_paid_line_minor: number
}

export type CouponEvaluationResult =
  | {
      applicable: true
      coupon_id: string
      code: string
      kind: CouponKind
      subtotal_minor: number
      discount_minor: number
      net_payable_minor: number
      line_allocations: CouponAllocationLine[]
    }
  | {
      applicable: false
      reason:
        | "invalid_input"
        | "coupon_inactive"
        | "not_started"
        | "expired"
        | "budget_exhausted"
        | "currency_mismatch"
        | "below_threshold"
        | "sign_in_required"
        | "not_new_customer"
        | "already_redeemed_by_customer"
        | "stacking_not_allowed"
      message: string
    }

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function normalizeCouponCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const upper = raw.trim().toUpperCase()
  return COUPON_CODE_PATTERN.test(upper) ? upper : null
}

export function allocateCouponDiscountAcrossLines(
  lines: ReadonlyArray<CouponCartLine>,
  totalDiscountMinor: number
): CouponAllocationLine[] {
  const grossLines = lines.map((line) => ({
    line_item_id: line.line_item_id,
    quantity: line.quantity,
    gross: BigInt(line.quantity) * BigInt(line.unit_price_minor),
  }))
  const totalGross = grossLines.reduce((acc, item) => acc + item.gross, 0n)
  const cappedDiscount =
    totalGross <= 0n || totalDiscountMinor <= 0
      ? 0n
      : BigInt(totalDiscountMinor) > totalGross
        ? totalGross
        : BigInt(totalDiscountMinor)

  if (cappedDiscount === 0n || totalGross === 0n) {
    return grossLines.map((item) => ({
      line_item_id: item.line_item_id,
      quantity: item.quantity,
      gross_line_minor: Number(item.gross),
      discount_share_minor: 0,
      net_paid_line_minor: Number(item.gross),
    }))
  }

  const provisional = grossLines.map((item, idx) => {
    const product = item.gross * cappedDiscount
    const floorShare = product / totalGross
    const remainder = product % totalGross
    return {
      idx,
      line_item_id: item.line_item_id,
      quantity: item.quantity,
      gross: item.gross,
      share: floorShare,
      remainder,
    }
  })

  let distributed = provisional.reduce((acc, item) => acc + item.share, 0n)
  let leftover = Number(cappedDiscount - distributed)

  const byRemainder = [...provisional].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder > a.remainder ? 1 : -1
    return a.line_item_id.localeCompare(b.line_item_id)
  })

  let remaining = leftover
  for (let i = 0; i < byRemainder.length && remaining > 0; i++) {
    if (byRemainder[i].share < byRemainder[i].gross) {
      byRemainder[i].share += 1n
      remaining -= 1
    }
  }

  return provisional.map((item) => {
    const shareNum = Number(item.share)
    const grossNum = Number(item.gross)
    return {
      line_item_id: item.line_item_id,
      quantity: item.quantity,
      gross_line_minor: grossNum,
      discount_share_minor: shareNum,
      net_paid_line_minor: grossNum - shareNum,
    }
  })
}

export function evaluateCouponApplication({
  coupon,
  currency_code,
  lines,
  appliedCouponCount = 0,
  customerId,
  priorNonCanceledOrderCount = 0,
  alreadyRedeemedByCustomer = false,
  nowMs = Date.now(),
}: {
  coupon: CouponRuleLike
  currency_code: "usd" | "eur"
  lines: ReadonlyArray<CouponCartLine>
  appliedCouponCount?: number
  customerId?: string | null
  priorNonCanceledOrderCount?: number
  alreadyRedeemedByCustomer?: boolean
  nowMs?: number
}): CouponEvaluationResult {
  if (!Number.isFinite(nowMs) || (currency_code !== "usd" && currency_code !== "eur")) {
    return { applicable: false, reason: "invalid_input", message: "Invalid currency or timestamp" }
  }
  if (
    typeof appliedCouponCount !== "number" ||
    !Number.isSafeInteger(appliedCouponCount) ||
    appliedCouponCount < 0
  ) {
    return { applicable: false, reason: "invalid_input", message: "Invalid appliedCouponCount" }
  }
  if (appliedCouponCount > 0) {
    return {
      applicable: false,
      reason: "stacking_not_allowed",
      message: "Only one coupon can be applied per order in Phase 1",
    }
  }
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 100) {
    return { applicable: false, reason: "invalid_input", message: "Cart must contain 1 to 100 lines" }
  }

  let subtotalBig = 0n
  const seenIds = new Set<string>()
  const normalizedLines: CouponCartLine[] = []
  for (let i = 0; i < lines.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(lines, i)) {
      return { applicable: false, reason: "invalid_input", message: "Sparse lines array is invalid" }
    }
    const line = lines[i]
    if (!isPlainRecord(line)) {
      return { applicable: false, reason: "invalid_input", message: "Invalid cart line item" }
    }
    for (const k of Object.keys(line)) {
      if (k !== "line_item_id" && k !== "quantity" && k !== "unit_price_minor") {
        return { applicable: false, reason: "invalid_input", message: `Unexpected line field: ${k}` }
      }
    }
    const trimmedLineId = typeof line.line_item_id === "string" ? line.line_item_id.trim() : ""
    if (
      !trimmedLineId ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(trimmedLineId) ||
      seenIds.has(trimmedLineId) ||
      typeof line.quantity !== "number" ||
      !Number.isSafeInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 10_000 ||
      typeof line.unit_price_minor !== "number" ||
      !Number.isSafeInteger(line.unit_price_minor) ||
      line.unit_price_minor < 0 ||
      line.unit_price_minor > 50_000_000
    ) {
      return { applicable: false, reason: "invalid_input", message: "Invalid cart line item" }
    }
    seenIds.add(trimmedLineId)
    normalizedLines.push({
      line_item_id: trimmedLineId,
      quantity: line.quantity,
      unit_price_minor: line.unit_price_minor,
    })
    subtotalBig += BigInt(line.quantity) * BigInt(line.unit_price_minor)
  }

  if (subtotalBig <= 0n || subtotalBig > 100_000_000n) {
    return { applicable: false, reason: "invalid_input", message: "Cart subtotal must be positive and bounded" }
  }
  const subtotalMinor = Number(subtotalBig)

  if (!coupon.is_active) {
    return { applicable: false, reason: "coupon_inactive", message: "Coupon is inactive" }
  }
  if (coupon.starts_at !== null && coupon.starts_at !== undefined) {
    const startMs = new Date(coupon.starts_at).getTime()
    if (Number.isNaN(startMs) || nowMs < startMs) {
      return { applicable: false, reason: "not_started", message: "Coupon promotion has not started yet" }
    }
  }
  if (coupon.ends_at !== null && coupon.ends_at !== undefined) {
    const endMs = new Date(coupon.ends_at).getTime()
    if (Number.isNaN(endMs) || nowMs >= endMs) {
      return { applicable: false, reason: "expired", message: "Coupon has expired" }
    }
  }
  if (coupon.total_limit > 0 && coupon.redeemed_count >= coupon.total_limit) {
    return {
      applicable: false,
      reason: "budget_exhausted",
      message: "Coupon redemption limit has been reached",
    }
  }

  if (coupon.currency_code !== null && coupon.currency_code !== currency_code) {
    return {
      applicable: false,
      reason: "currency_mismatch",
      message: `Coupon requires ${coupon.currency_code.toUpperCase()} currency`,
    }
  }

  if (subtotalMinor < coupon.min_subtotal_minor) {
    return {
      applicable: false,
      reason: "below_threshold",
      message: "Order subtotal does not meet the coupon minimum threshold",
    }
  }

  if (alreadyRedeemedByCustomer) {
    return {
      applicable: false,
      reason: "already_redeemed_by_customer",
      message: "You have already used this coupon",
    }
  }

  if (coupon.kind === "new_customer") {
    if (!customerId || !/^cus_[A-Za-z0-9_-]{1,128}$/.test(customerId)) {
      return {
        applicable: false,
        reason: "sign_in_required",
        message: "New-customer coupons require a signed-in member account",
      }
    }
    if (priorNonCanceledOrderCount > 0) {
      return {
        applicable: false,
        reason: "not_new_customer",
        message: "New-customer coupons are restricted to members placing their first order",
      }
    }
  }

  let rawDiscountMinor = 0
  if (coupon.kind === "percentage") {
    const bps = BigInt(coupon.percentage_bps)
    let computed = Number((subtotalBig * bps + 5_000n) / 10_000n)
    if (
      typeof coupon.max_discount_minor === "number" &&
      coupon.max_discount_minor > 0 &&
      computed > coupon.max_discount_minor
    ) {
      computed = coupon.max_discount_minor
    }
    rawDiscountMinor = computed
  } else {
    rawDiscountMinor = coupon.value_minor
  }

  const effectiveDiscountMinor = Math.min(subtotalMinor, Math.max(0, rawDiscountMinor))
  const allocations = allocateCouponDiscountAcrossLines(normalizedLines, effectiveDiscountMinor)

  return {
    applicable: true,
    coupon_id: coupon.id,
    code: coupon.code,
    kind: coupon.kind,
    subtotal_minor: subtotalMinor,
    discount_minor: effectiveDiscountMinor,
    net_payable_minor: subtotalMinor - effectiveDiscountMinor,
    line_allocations: allocations,
  }
}

export function validateCouponCreatePayload(
  body: unknown
):
  | {
      value: Omit<CouponRuleLike, "id" | "redeemed_count">
    }
  | { error: string } {
  if (!isPlainRecord(body)) return { error: "Coupon payload must be an object" }
  const allowed = new Set([
    "code",
    "kind",
    "currency_code",
    "min_subtotal_minor",
    "value_minor",
    "percentage_bps",
    "max_discount_minor",
    "total_limit",
    "starts_at",
    "ends_at",
    "is_active",
  ])
  for (const k of Object.keys(body)) {
    if (!allowed.has(k)) return { error: `Unexpected coupon field: ${k}` }
  }

  const code = normalizeCouponCode(body.code)
  if (!code) return { error: "Coupon code must match ^[A-Z0-9][A-Z0-9_-]{2,31}$" }

  const kind = body.kind
  if (typeof kind !== "string" || !(COUPON_KINDS as readonly string[]).includes(kind)) {
    return { error: "Invalid coupon kind" }
  }

  let currency: "usd" | "eur" | null = null
  if (body.currency_code !== undefined && body.currency_code !== null && body.currency_code !== "") {
    if (body.currency_code !== "usd" && body.currency_code !== "eur") {
      return { error: "currency_code must be usd or eur" }
    }
    currency = body.currency_code
  }
  if (kind !== "percentage" && currency === null) {
    return { error: "Fixed-amount coupons require an explicit currency_code" }
  }

  const minSub = body.min_subtotal_minor === undefined ? 0 : body.min_subtotal_minor
  if (typeof minSub !== "number" || !Number.isSafeInteger(minSub) || minSub < 0 || minSub > 50_000_000) {
    return { error: "Invalid min_subtotal_minor" }
  }

  const valMinor = body.value_minor === undefined ? 0 : body.value_minor
  const pctBps = body.percentage_bps === undefined ? 0 : body.percentage_bps
  if (kind === "percentage") {
    if (typeof pctBps !== "number" || !Number.isSafeInteger(pctBps) || pctBps < 100 || pctBps > 9_000) {
      return { error: "percentage_bps must be an integer between 100 (1%) and 9000 (90%)" }
    }
    if (valMinor !== 0) {
      return { error: "percentage coupons must have value_minor = 0" }
    }
  } else {
    if (
      typeof valMinor !== "number" ||
      !Number.isSafeInteger(valMinor) ||
      valMinor < 1 ||
      valMinor > 5_000_000
    ) {
      return { error: "value_minor must be a positive integer" }
    }
    if (kind === "threshold_fixed" && minSub < valMinor) {
      return { error: "threshold_fixed min_subtotal_minor must be >= value_minor" }
    }
    if (pctBps !== 0) {
      return { error: "Fixed-amount coupons must have percentage_bps = 0" }
    }
  }

  let maxDisc: number | null = null
  if (body.max_discount_minor !== undefined && body.max_discount_minor !== null) {
    if (
      typeof body.max_discount_minor !== "number" ||
      !Number.isSafeInteger(body.max_discount_minor) ||
      body.max_discount_minor < 1 ||
      body.max_discount_minor > 50_000_000
    ) {
      return { error: "Invalid max_discount_minor" }
    }
    maxDisc = body.max_discount_minor
  }

  const limit = body.total_limit === undefined ? 100 : body.total_limit
  if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > 1_000_000) {
    return { error: "total_limit must be an integer between 1 and 1000000" }
  }

  const startsAt = parseIsoTimestamp(body.starts_at)
  const endsAt = parseIsoTimestamp(body.ends_at)
  if (startsAt === "invalid" || endsAt === "invalid") {
    return { error: "Invalid starts_at or ends_at timestamp" }
  }
  if (startsAt && endsAt && startsAt.getTime() >= endsAt.getTime()) {
    return { error: "starts_at must be earlier than ends_at" }
  }

  const isActive = body.is_active === undefined ? true : body.is_active
  if (typeof isActive !== "boolean") return { error: "is_active must be a boolean" }

  return {
    value: {
      code,
      kind: kind as CouponKind,
      currency_code: currency,
      min_subtotal_minor: minSub,
      value_minor: valMinor,
      percentage_bps: pctBps,
      max_discount_minor: maxDisc,
      total_limit: limit,
      starts_at: startsAt,
      ends_at: endsAt,
      is_active: isActive,
    },
  }
}
