export type SupportedQuoteCurrency = "usd" | "eur"
export type ShippingTierCode = "standard" | "express"

export type QuoteLineInput = {
  quantity: number
  unit_price_minor: number
  weight_grams?: number
}

export type ShippingTaxEstimateInput = {
  country_code: string
  province?: string | null
  currency_code: SupportedQuoteCurrency
  shipping_tier?: ShippingTierCode
  discount_minor?: number
  items: ReadonlyArray<QuoteLineInput>
}

export type ShippingOptionQuote = {
  code: ShippingTierCode
  label_en: string
  label_zh: string
  amount_minor: number
  estimated_days_min: number
  estimated_days_max: number
}

export type ShippingTaxEstimateResult =
  | {
      deliverable: true
      country_code: string
      province: string | null
      currency_code: SupportedQuoteCurrency
      selected_tier: ShippingTierCode
      total_items: number
      total_weight_grams: number
      subtotal_minor: number
      discount_minor: number
      shipping_minor: number
      tax_rate_bps: number
      tax_exempt: boolean
      shipping_taxable: boolean
      tax_minor: number
      total_minor: number
      available_shipping_options: ShippingOptionQuote[]
      tax_source: "deterministic_local_schedule"
    }
  | {
      deliverable: false
      reason: "invalid_input" | "undeliverable_region" | "state_required" | "invalid_state"
      message: string
    }

type UsStateTaxRule = {
  rate_bps: number
  shipping_taxable: boolean
}

const UNDELIVERABLE_US_TERRITORIES = new Set(["PR", "GU", "VI", "AS", "MP", "AA", "AE", "AP"])
const REMOTE_US_STATES = new Set(["AK", "HI"])
const SUPPORTED_EU_COUNTRIES = new Set(["gb", "de", "dk", "se", "fr", "es", "it"])

const US_STATE_TAX_SCHEDULE: Readonly<Record<string, UsStateTaxRule>> = Object.freeze({
  AL: { rate_bps: 400, shipping_taxable: false },
  AK: { rate_bps: 0, shipping_taxable: false },
  AZ: { rate_bps: 560, shipping_taxable: false },
  AR: { rate_bps: 650, shipping_taxable: true },
  CA: { rate_bps: 725, shipping_taxable: false },
  CO: { rate_bps: 290, shipping_taxable: false },
  CT: { rate_bps: 635, shipping_taxable: true },
  DE: { rate_bps: 0, shipping_taxable: false },
  DC: { rate_bps: 600, shipping_taxable: true },
  FL: { rate_bps: 600, shipping_taxable: false },
  GA: { rate_bps: 400, shipping_taxable: true },
  HI: { rate_bps: 400, shipping_taxable: true },
  ID: { rate_bps: 600, shipping_taxable: false },
  IL: { rate_bps: 625, shipping_taxable: false },
  IN: { rate_bps: 700, shipping_taxable: true },
  IA: { rate_bps: 600, shipping_taxable: false },
  KS: { rate_bps: 650, shipping_taxable: true },
  KY: { rate_bps: 600, shipping_taxable: true },
  LA: { rate_bps: 445, shipping_taxable: false },
  ME: { rate_bps: 550, shipping_taxable: false },
  MD: { rate_bps: 600, shipping_taxable: false },
  MA: { rate_bps: 625, shipping_taxable: false },
  MI: { rate_bps: 600, shipping_taxable: true },
  MN: { rate_bps: 688, shipping_taxable: true },
  MS: { rate_bps: 700, shipping_taxable: true },
  MO: { rate_bps: 423, shipping_taxable: false },
  MT: { rate_bps: 0, shipping_taxable: false },
  NE: { rate_bps: 550, shipping_taxable: true },
  NV: { rate_bps: 685, shipping_taxable: false },
  NH: { rate_bps: 0, shipping_taxable: false },
  NJ: { rate_bps: 663, shipping_taxable: true },
  NM: { rate_bps: 488, shipping_taxable: true },
  NY: { rate_bps: 400, shipping_taxable: true },
  NC: { rate_bps: 475, shipping_taxable: true },
  ND: { rate_bps: 500, shipping_taxable: true },
  OH: { rate_bps: 575, shipping_taxable: true },
  OK: { rate_bps: 450, shipping_taxable: false },
  OR: { rate_bps: 0, shipping_taxable: false },
  PA: { rate_bps: 600, shipping_taxable: true },
  RI: { rate_bps: 700, shipping_taxable: false },
  SC: { rate_bps: 600, shipping_taxable: true },
  SD: { rate_bps: 420, shipping_taxable: true },
  TN: { rate_bps: 700, shipping_taxable: true },
  TX: { rate_bps: 625, shipping_taxable: true },
  UT: { rate_bps: 610, shipping_taxable: false },
  VT: { rate_bps: 600, shipping_taxable: true },
  VA: { rate_bps: 530, shipping_taxable: false },
  WA: { rate_bps: 650, shipping_taxable: true },
  WV: { rate_bps: 600, shipping_taxable: true },
  WI: { rate_bps: 500, shipping_taxable: true },
  WY: { rate_bps: 400, shipping_taxable: false },
})

const EU_VAT_BPS: Readonly<Record<string, number>> = Object.freeze({
  gb: 2000,
  de: 1900,
  dk: 2500,
  se: 2500,
  fr: 2000,
  es: 2100,
  it: 2200,
})

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function roundHalfUpBps(amountMinor: bigint, rateBps: number): bigint {
  if (amountMinor <= 0n || rateBps <= 0) return 0n
  return (amountMinor * BigInt(rateBps) + 5_000n) / 10_000n
}

function computeShippingOptions({
  country,
  province,
  subtotalAfterDiscountMinor,
  totalItems,
  totalWeightGrams,
}: {
  country: string
  province: string | null
  subtotalAfterDiscountMinor: number
  totalItems: number
  totalWeightGrams: number
}): ShippingOptionQuote[] {
  const extraKgSteps = Math.max(0, Math.ceil((totalWeightGrams - 1_000) / 1_000))
  const extraItemSteps = Math.max(0, totalItems - 1)

  if (country === "us") {
    const isRemote = province !== null && REMOTE_US_STATES.has(province)
    const remoteSurcharge = isRemote ? 1_200 : 0
    const rawStandard = 800 + extraKgSteps * 250 + extraItemSteps * 100 + remoteSurcharge
    const standardMinor =
      !isRemote && subtotalAfterDiscountMinor >= 9_900 ? 0 : rawStandard
    const expressMinor = 1_800 + extraKgSteps * 450 + extraItemSteps * 150 + remoteSurcharge * 2
    return [
      {
        code: "standard",
        label_en: "Standard Tracked Shipping",
        label_zh: "标准追踪物流",
        amount_minor: standardMinor,
        estimated_days_min: isRemote ? 6 : 3,
        estimated_days_max: isRemote ? 10 : 6,
      },
      {
        code: "express",
        label_en: "Express Air Priority",
        label_zh: "特快航空专线",
        amount_minor: expressMinor,
        estimated_days_min: isRemote ? 3 : 1,
        estimated_days_max: isRemote ? 5 : 3,
      },
    ]
  }

  const standardMinor =
    subtotalAfterDiscountMinor >= 12_000
      ? 0
      : 1_000 + extraKgSteps * 300 + extraItemSteps * 120
  const expressMinor = 2_200 + extraKgSteps * 500 + extraItemSteps * 200
  return [
    {
      code: "standard",
      label_en: "Standard International Shipping",
      label_zh: "国际标准配送",
      amount_minor: standardMinor,
      estimated_days_min: 4,
      estimated_days_max: 7,
    },
    {
      code: "express",
      label_en: "Express International Courier",
      label_zh: "国际特快专递",
      amount_minor: expressMinor,
      estimated_days_min: 2,
      estimated_days_max: 4,
    },
  ]
}

export function estimateShippingAndTax(rawInput: unknown): ShippingTaxEstimateResult {
  if (!isPlainRecord(rawInput)) {
    return { deliverable: false, reason: "invalid_input", message: "Payload must be an object" }
  }
  const allowedKeys = new Set([
    "country_code",
    "province",
    "currency_code",
    "shipping_tier",
    "discount_minor",
    "items",
  ])
  for (const key of Object.keys(rawInput)) {
    if (!allowedKeys.has(key)) {
      return { deliverable: false, reason: "invalid_input", message: `Unexpected field: ${key}` }
    }
  }

  const country =
    typeof rawInput.country_code === "string" ? rawInput.country_code.trim().toLowerCase() : ""
  if (!/^[a-z]{2}$/.test(country)) {
    return { deliverable: false, reason: "invalid_input", message: "Invalid ISO-2 country_code" }
  }

  const currency = rawInput.currency_code
  if (currency !== "usd" && currency !== "eur") {
    return { deliverable: false, reason: "invalid_input", message: "Unsupported currency_code" }
  }

  const tier: ShippingTierCode =
    rawInput.shipping_tier === undefined ? "standard" : (rawInput.shipping_tier as ShippingTierCode)
  if (tier !== "standard" && tier !== "express") {
    return { deliverable: false, reason: "invalid_input", message: "Invalid shipping_tier" }
  }

  const discountMinor = rawInput.discount_minor === undefined ? 0 : rawInput.discount_minor
  if (
    typeof discountMinor !== "number" ||
    !Number.isSafeInteger(discountMinor) ||
    discountMinor < 0 ||
    discountMinor > 100_000_000
  ) {
    return { deliverable: false, reason: "invalid_input", message: "Invalid discount_minor" }
  }

  if (!Array.isArray(rawInput.items) || rawInput.items.length === 0 || rawInput.items.length > 100) {
    return { deliverable: false, reason: "invalid_input", message: "items must contain 1 to 100 lines" }
  }

  let subtotalBig = 0n
  let totalItems = 0
  let totalWeightGrams = 0

  for (let i = 0; i < rawInput.items.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(rawInput.items, i)) {
      return { deliverable: false, reason: "invalid_input", message: "Sparse items array is invalid" }
    }
    const line = rawInput.items[i]
    if (!isPlainRecord(line)) {
      return { deliverable: false, reason: "invalid_input", message: "Invalid item entry" }
    }
    for (const lineKey of Object.keys(line)) {
      if (lineKey !== "quantity" && lineKey !== "unit_price_minor" && lineKey !== "weight_grams") {
        return { deliverable: false, reason: "invalid_input", message: `Unexpected item field: ${lineKey}` }
      }
    }
    const qty = line.quantity
    const price = line.unit_price_minor
    const weight = line.weight_grams === undefined ? 400 : line.weight_grams
    if (
      typeof qty !== "number" ||
      !Number.isSafeInteger(qty) ||
      qty < 1 ||
      qty > 10_000 ||
      typeof price !== "number" ||
      !Number.isSafeInteger(price) ||
      price < 0 ||
      price > 50_000_000 ||
      typeof weight !== "number" ||
      !Number.isSafeInteger(weight) ||
      weight < 0 ||
      weight > 500_000
    ) {
      return { deliverable: false, reason: "invalid_input", message: "Invalid line item quantity, price or weight" }
    }
    totalItems += qty
    totalWeightGrams += qty * weight
    subtotalBig += BigInt(qty) * BigInt(price)
  }

  if (subtotalBig > 100_000_000n) {
    return { deliverable: false, reason: "invalid_input", message: "Order subtotal exceeds single-checkout cap" }
  }
  const subtotalMinor = Number(subtotalBig)
  const effectiveDiscountMinor = Math.min(discountMinor, subtotalMinor)
  const discountedMerchandiseMinor = subtotalMinor - effectiveDiscountMinor

  let normalizedProvince: string | null = null
  if (rawInput.province !== undefined && rawInput.province !== null) {
    if (typeof rawInput.province !== "string") {
      return { deliverable: false, reason: "invalid_state", message: "Invalid province value" }
    }
    const trimmedProvince = rawInput.province.trim()
    if (trimmedProvince) {
      if (!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,31}$/.test(trimmedProvince)) {
        return { deliverable: false, reason: "invalid_state", message: "Invalid province value" }
      }
      normalizedProvince = trimmedProvince.toUpperCase()
    }
  }

  let taxRateBps = 0
  let shippingTaxable = false

  if (country === "us") {
    if (currency !== "usd") {
      return { deliverable: false, reason: "invalid_input", message: "US destinations require USD currency" }
    }
    if (!normalizedProvince) {
      return {
        deliverable: false,
        reason: "state_required",
        message: "US shipping and sales tax require a 2-letter state code",
      }
    }
    if (UNDELIVERABLE_US_TERRITORIES.has(normalizedProvince)) {
      return {
        deliverable: false,
        reason: "undeliverable_region",
        message: `Delivery to ${normalizedProvince} is not available in Phase 1`,
      }
    }
    if (!Object.prototype.hasOwnProperty.call(US_STATE_TAX_SCHEDULE, normalizedProvince)) {
      return {
        deliverable: false,
        reason: "invalid_state",
        message: `Unrecognized US state code: ${normalizedProvince}`,
      }
    }
    const stateRule = US_STATE_TAX_SCHEDULE[normalizedProvince]
    taxRateBps = stateRule.rate_bps
    shippingTaxable = stateRule.shipping_taxable
  } else if (SUPPORTED_EU_COUNTRIES.has(country)) {
    if (currency !== "eur") {
      return { deliverable: false, reason: "invalid_input", message: "European destinations require EUR currency" }
    }
    taxRateBps = EU_VAT_BPS[country] ?? 0
    shippingTaxable = true
  } else {
    return {
      deliverable: false,
      reason: "undeliverable_region",
      message: `Country ${country.toUpperCase()} is outside Phase 1 shipping zones`,
    }
  }

  const options = computeShippingOptions({
    country,
    province: normalizedProvince,
    subtotalAfterDiscountMinor: discountedMerchandiseMinor,
    totalItems,
    totalWeightGrams,
  })
  const chosenOption = options.find((opt) => opt.code === tier) ?? options[0]
  const shippingMinor = chosenOption.amount_minor
  const taxableBaseBig =
    BigInt(discountedMerchandiseMinor) + (shippingTaxable ? BigInt(shippingMinor) : 0n)
  const taxBig = roundHalfUpBps(taxableBaseBig, taxRateBps)
  const taxMinor = Number(taxBig)
  const totalMinor = discountedMerchandiseMinor + shippingMinor + taxMinor

  return {
    deliverable: true,
    country_code: country,
    province: normalizedProvince,
    currency_code: currency,
    selected_tier: chosenOption.code,
    total_items: totalItems,
    total_weight_grams: totalWeightGrams,
    subtotal_minor: subtotalMinor,
    discount_minor: effectiveDiscountMinor,
    shipping_minor: shippingMinor,
    tax_rate_bps: taxRateBps,
    tax_exempt: taxRateBps === 0,
    shipping_taxable: shippingTaxable,
    tax_minor: taxMinor,
    total_minor: totalMinor,
    available_shipping_options: options,
    tax_source: "deterministic_local_schedule",
  }
}
