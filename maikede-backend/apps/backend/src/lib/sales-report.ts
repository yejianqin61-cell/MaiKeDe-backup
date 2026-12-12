import {
  DEFAULT_SELF_MERCHANT,
  MERCHANT_ID_PATTERN,
  MerchantSite,
  deriveOrderMerchantOwnership,
} from "./merchant-ownership"

export const REPORT_CURRENCIES = ["usd", "eur"] as const
export type ReportCurrency = (typeof REPORT_CURRENCIES)[number]

export const REPORT_GRANULARITIES = ["day", "week", "month"] as const
export type ReportGranularity = (typeof REPORT_GRANULARITIES)[number]

export type ParsedSalesReportQuery = {
  from_date: string | null
  to_date: string | null
  from_ms: number | null
  to_ms: number | null
  granularity: ReportGranularity
  timezone: string
  currency_code: ReportCurrency | null
  merchant_id: string | null
  site: MerchantSite | null
  include_orders: boolean
}

export type SalesTimeBucket = {
  bucket_key: string
  order_count: number
  gross_captured_minor: string
  refunded_minor: string
  net_sales_minor: string
  average_order_value_minor: string
  refund_rate_bps: number
}

export type SalesOrderReconciliationRow = {
  order_id: string
  created_at: string
  local_date: string
  bucket_key: string
  currency_code: ReportCurrency
  merchant_id: string
  is_single_merchant: boolean
  gross_captured_minor: string
  refunded_minor: string
  net_sales_minor: string
}

export type CurrencySalesLedger = {
  currency_code: ReportCurrency
  order_count: number
  canceled_order_count: number
  unpaid_order_count: number
  gross_captured_minor: string
  refunded_minor: string
  net_sales_minor: string
  over_refunded_minor: string
  average_order_value_minor: string
  refund_rate_bps: number
  buckets: SalesTimeBucket[]
  reconciliation_orders: SalesOrderReconciliationRow[]
}

export type SalesReportAnomaly = {
  order_id: string
  kind:
    | "canceled_order_has_unrefunded_capture"
    | "refund_exceeds_capture"
    | "multi_merchant_order_split"
    | "order_merchant_metadata_mismatch"
    | "after_sales_unmatched_refund_intent"
    | "invalid_capture_amount"
    | "invalid_refund_amount"
  detail: string
}

export type CompiledSalesReport = {
  attribution: "order_cohort"
  granularity: ReportGranularity
  timezone: string
  filters: {
    from: string | null
    to: string | null
    currency_code: ReportCurrency | null
    merchant_id: string | null
    site: MerchantSite | null
  }
  ledgers: Record<ReportCurrency, CurrencySalesLedger>
  active_currencies: ReportCurrency[]
  anomalies: SalesReportAnomaly[]
}

export type SalesReportOrderInput = {
  id?: string | null
  status?: string | null
  canceled_at?: string | Date | null
  created_at?: string | Date | null
  currency_code?: string | null
  metadata?: Record<string, unknown> | null
  items?: ReadonlyArray<{
    id?: string | null
    product_id?: string | null
    quantity?: number | null
  } | null | undefined> | null
  payment_collections?: ReadonlyArray<{
    payments?: ReadonlyArray<{
      id?: string | null
      canceled_at?: string | Date | null
      captures?: ReadonlyArray<{
        id?: string | null
        amount?: unknown
        raw_amount?: { value?: unknown } | null
      } | null | undefined> | null
      refunds?: ReadonlyArray<{
        id?: string | null
        status?: string | null
        amount?: unknown
        raw_amount?: { value?: unknown } | null
      } | null | undefined> | null
    } | null | undefined> | null
  } | null | undefined> | null
}

export type SalesReportRefundIntentInput = {
  id?: string | null
  payment_id?: string | null
  currency_code?: string | null
  status?: string | null
  amount_minor?: string | null
  deleted_at?: string | Date | null
}

export type SalesReportAfterSalesInput = {
  id?: string | null
  order_id?: string | null
  currency_code?: string | null
  status?: string | null
  requested_amount_minor?: string | null
  refund_intent_id?: string | null
}

const ALLOWED_QUERY_KEYS = new Set([
  "from",
  "to",
  "granularity",
  "timezone",
  "currency_code",
  "merchant_id",
  "site",
  "include_orders",
])

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/
const TIMEZONE_CHARS_PATTERN = /^[A-Za-z0-9_+\-/]{1,64}$/
const MINOR_STRING_PATTERN = /^(?:0|[1-9][0-9]{0,17})$/
const MAX_REPORT_WINDOW_DAYS = 366
const MAX_RECONCILIATION_ORDERS = 100

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function daysInGregorianMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

export function isValidGregorianDateParts(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || year < 1970 || year > 2100) return false
  if (!Number.isInteger(month) || month < 1 || month > 12) return false
  if (!Number.isInteger(day) || day < 1 || day > daysInGregorianMonth(year, month)) return false
  return true
}

export function parseStrictDateOnly(raw: string): { date: string; epochDay: number } | null {
  const match = DATE_ONLY_PATTERN.exec(raw.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!isValidGregorianDateParts(year, month, day)) return null
  const utcMs = Date.UTC(year, month - 1, day)
  return {
    date: `${match[1]}-${match[2]}-${match[3]}`,
    epochDay: Math.floor(utcMs / 86_400_000),
  }
}

export function parseStrictIsoTimestampMs(raw: string): number | null {
  const match = ISO_TIMESTAMP_PATTERN.exec(raw.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6])
  if (!isValidGregorianDateParts(year, month, day)) return null
  if (hour > 23 || minute > 59 || second > 59) return null
  const fracRaw = match[7] ? match[7].slice(0, 3).padEnd(3, "0") : "000"
  const ms = Number(fracRaw)
  let offsetMinutes = 0
  if (match[8] !== "Z") {
    const sign = match[9] === "-" ? -1 : 1
    const offHour = Number(match[10])
    const offMin = Number(match[11])
    if (offHour > 14 || (offHour === 14 && offMin > 0) || offMin > 59) return null
    if (sign === -1 && offHour === 0 && offMin === 0) return null
    offsetMinutes = sign * (offHour * 60 + offMin)
  }
  return Date.UTC(year, month - 1, day, hour, minute, second, ms) - offsetMinutes * 60_000
}

export function isValidIanaTimezone(raw: unknown): raw is string {
  if (typeof raw !== "string") return false
  const trimmed = raw.trim()
  if (!TIMEZONE_CHARS_PATTERN.test(trimmed)) return false
  if (trimmed.includes("..")) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed }).format(new Date(0))
    return true
  } catch {
    return false
  }
}

const localDateFormatters = new Map<string, Intl.DateTimeFormat>()

function getLocalDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = localDateFormatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      calendar: "iso8601",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
    localDateFormatters.set(timeZone, formatter)
  }
  return formatter
}

export function formatLocalDateInTimezone(utcMs: number, timeZone: string): string {
  const formatter = getLocalDateFormatter(timeZone)
  const parts = formatter.formatToParts(new Date(utcMs))
  const year = parts.find((p) => p.type === "year")?.value ?? "1970"
  const month = parts.find((p) => p.type === "month")?.value ?? "01"
  const day = parts.find((p) => p.type === "day")?.value ?? "01"
  return `${year}-${month}-${day}`
}

export function computeBucketKeyFromLocalDate(
  localDate: string,
  granularity: ReportGranularity
): string {
  if (granularity === "day") return localDate
  if (granularity === "month") return localDate.slice(0, 7)
  const match = DATE_ONLY_PATTERN.exec(localDate.trim())
  if (!match) return localDate
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (
    !Number.isInteger(y) ||
    y < 1969 ||
    y > 2101 ||
    !Number.isInteger(m) ||
    m < 1 ||
    m > 12 ||
    !Number.isInteger(d) ||
    d < 1 ||
    d > daysInGregorianMonth(y, m)
  ) {
    return localDate
  }
  const utcDate = new Date(Date.UTC(y, m - 1, d))
  const weekday = utcDate.getUTCDay()
  const diffToMonday = weekday === 0 ? -6 : 1 - weekday
  utcDate.setUTCDate(utcDate.getUTCDate() + diffToMonday)
  const wy = String(utcDate.getUTCFullYear()).padStart(4, "0")
  const wm = String(utcDate.getUTCMonth() + 1).padStart(2, "0")
  const wd = String(utcDate.getUTCDate()).padStart(2, "0")
  return `${wy}-${wm}-${wd}`
}

function unwrapNumericValue(raw: unknown): unknown {
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw) && "value" in raw) {
    return (raw as { value: unknown }).value
  }
  return raw
}

function isExplicitZeroAmount(raw: unknown): boolean {
  const val = unwrapNumericValue(raw)
  if (val === 0 || val === 0n) return true
  if (typeof val === "string") {
    return /^0(?:\.0+)?$/.test(val.trim())
  }
  return false
}

export function parseReportMajorDecimalToMinor(raw: unknown): bigint {
  const unwrapped = unwrapNumericValue(raw)
  if (typeof unwrapped === "bigint") {
    return unwrapped >= 0n ? unwrapped : 0n
  }
  if (typeof unwrapped === "number") {
    if (!Number.isFinite(unwrapped) || unwrapped <= 0 || unwrapped > 99_999_999_999_999) return 0n
    const fixed = unwrapped.toFixed(6)
    const match = /^(0|[1-9][0-9]{0,13})\.([0-9]{2})0000$/.exec(fixed)
    if (!match) return 0n
    return BigInt(match[1]) * 100n + BigInt(match[2])
  }
  if (typeof unwrapped === "string") {
    const match = /^(0|[1-9][0-9]{0,13})(?:\.([0-9]{1,2})0*)?$/.exec(unwrapped.trim())
    if (!match) return 0n
    return BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"))
  }
  return 0n
}

export function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n || numerator <= 0n) return 0n
  return (numerator * 2n + denominator) / (2n * denominator)
}

export function computeRefundRateBps(refundedMinor: bigint, grossMinor: bigint): number {
  if (grossMinor <= 0n || refundedMinor <= 0n) return 0
  if (refundedMinor >= grossMinor) return 10_000
  return Number(roundHalfUpDiv(refundedMinor * 10_000n, grossMinor))
}

export function parseSalesReportQuery(
  rawQuery: unknown
): { ok: true; value: ParsedSalesReportQuery; rawFrom: string | null; rawTo: string | null } | { ok: false; error: string } {
  if (rawQuery !== undefined && rawQuery !== null && !isPlainRecord(rawQuery)) {
    return { ok: false, error: "Query parameters must be a plain object" }
  }
  const q = (rawQuery ?? {}) as Record<string, unknown>
  for (const key of Object.keys(q)) {
    if (!ALLOWED_QUERY_KEYS.has(key)) {
      return { ok: false, error: `Unsupported report query parameter: ${key}` }
    }
  }

  let granularity: ReportGranularity = "day"
  if (q.granularity !== undefined && q.granularity !== "") {
    if (
      typeof q.granularity !== "string" ||
      !(REPORT_GRANULARITIES as readonly string[]).includes(q.granularity)
    ) {
      return { ok: false, error: "granularity must be day, week, or month" }
    }
    granularity = q.granularity as ReportGranularity
  }

  let timezone = "UTC"
  if (q.timezone !== undefined && q.timezone !== "") {
    if (!isValidIanaTimezone(q.timezone)) {
      return { ok: false, error: "timezone must be a valid IANA timezone identifier" }
    }
    timezone = q.timezone.trim()
  }

  let currency_code: ReportCurrency | null = null
  if (q.currency_code !== undefined && q.currency_code !== "") {
    if (typeof q.currency_code !== "string") {
      return { ok: false, error: "currency_code must be usd or eur" }
    }
    const normalizedCurrency = q.currency_code.trim().toLowerCase()
    if (!(REPORT_CURRENCIES as readonly string[]).includes(normalizedCurrency)) {
      return { ok: false, error: "currency_code must be usd or eur" }
    }
    currency_code = normalizedCurrency as ReportCurrency
  }

  let merchant_id: string | null = null
  if (q.merchant_id !== undefined && q.merchant_id !== "") {
    if (typeof q.merchant_id !== "string" || !MERCHANT_ID_PATTERN.test(q.merchant_id.trim())) {
      return { ok: false, error: "merchant_id must match merch_[a-z0-9_-]{2,64}" }
    }
    merchant_id = q.merchant_id.trim()
  }

  let site: MerchantSite | null = null
  if (q.site !== undefined && q.site !== "") {
    if (q.site !== "international" && q.site !== "cn_reserved") {
      return { ok: false, error: "site must be international or cn_reserved" }
    }
    site = q.site
  }

  let include_orders = true
  if (q.include_orders !== undefined && q.include_orders !== "") {
    if (q.include_orders === "true" || q.include_orders === true) {
      include_orders = true
    } else if (q.include_orders === "false" || q.include_orders === false) {
      include_orders = false
    } else {
      return { ok: false, error: "include_orders must be true or false" }
    }
  }

  const rawFrom =
    q.from !== undefined && q.from !== ""
      ? typeof q.from === "string"
        ? q.from.trim()
        : "INVALID"
      : null
  const rawTo =
    q.to !== undefined && q.to !== ""
      ? typeof q.to === "string"
        ? q.to.trim()
        : "INVALID"
      : null

  if (rawFrom === "INVALID" || rawTo === "INVALID") {
    return { ok: false, error: "from and to must be ISO date or timestamp strings" }
  }

  let from_date: string | null = null
  let to_date: string | null = null
  let from_ms: number | null = null
  let to_ms: number | null = null
  let fromKind: "date" | "instant" | null = null
  let toKind: "date" | "instant" | null = null
  let fromEpochDay: number | null = null
  let toEpochDay: number | null = null

  if (rawFrom !== null) {
    const d = parseStrictDateOnly(rawFrom)
    if (d) {
      from_date = d.date
      fromEpochDay = d.epochDay
      fromKind = "date"
    } else {
      const ms = parseStrictIsoTimestampMs(rawFrom)
      if (ms === null) {
        return { ok: false, error: "from must be a valid YYYY-MM-DD date or ISO-8601 timestamp" }
      }
      from_ms = ms
      fromKind = "instant"
    }
  }

  if (rawTo !== null) {
    const d = parseStrictDateOnly(rawTo)
    if (d) {
      to_date = d.date
      toEpochDay = d.epochDay
      toKind = "date"
    } else {
      const ms = parseStrictIsoTimestampMs(rawTo)
      if (ms === null) {
        return { ok: false, error: "to must be a valid YYYY-MM-DD date or ISO-8601 timestamp" }
      }
      to_ms = ms
      toKind = "instant"
    }
  }

  if (fromKind && toKind && fromKind !== toKind) {
    return {
      ok: false,
      error: "from and to must both be YYYY-MM-DD dates or both be ISO-8601 timestamps",
    }
  }

  if (fromKind === "date" && toKind === "date" && fromEpochDay !== null && toEpochDay !== null) {
    if (fromEpochDay > toEpochDay) {
      return { ok: false, error: "from date must not be after to date" }
    }
    if (toEpochDay - fromEpochDay > MAX_REPORT_WINDOW_DAYS) {
      return { ok: false, error: `Report window cannot exceed ${MAX_REPORT_WINDOW_DAYS} days` }
    }
  }

  if (fromKind === "instant" && toKind === "instant" && from_ms !== null && to_ms !== null) {
    if (from_ms > to_ms) {
      return { ok: false, error: "from timestamp must not be after to timestamp" }
    }
    if (to_ms - from_ms > MAX_REPORT_WINDOW_DAYS * 86_400_000) {
      return { ok: false, error: `Report window cannot exceed ${MAX_REPORT_WINDOW_DAYS} days` }
    }
  }

  return {
    ok: true,
    rawFrom,
    rawTo,
    value: {
      from_date,
      to_date,
      from_ms,
      to_ms,
      granularity,
      timezone,
      currency_code,
      merchant_id,
      site,
      include_orders,
    },
  }
}

function emptyLedger(currency_code: ReportCurrency): CurrencySalesLedger {
  return {
    currency_code,
    order_count: 0,
    canceled_order_count: 0,
    unpaid_order_count: 0,
    gross_captured_minor: "0",
    refunded_minor: "0",
    net_sales_minor: "0",
    over_refunded_minor: "0",
    average_order_value_minor: "0",
    refund_rate_bps: 0,
    buckets: [],
    reconciliation_orders: [],
  }
}

function normalizeOrderTimestampMs(raw: string | Date | null | undefined): {
  ms: number
  iso: string
} | null {
  if (raw instanceof Date) {
    const ms = raw.getTime()
    if (!Number.isFinite(ms) || ms < 0 || ms >= Date.UTC(2101, 0, 1)) return null
    return { ms, iso: raw.toISOString() }
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim()
    const strictMs = parseStrictIsoTimestampMs(trimmed)
    if (strictMs !== null) {
      return { ms: strictMs, iso: new Date(strictMs).toISOString() }
    }
    const dateOnly = parseStrictDateOnly(trimmed)
    if (dateOnly) {
      const ms = dateOnly.epochDay * 86_400_000
      return { ms, iso: new Date(ms).toISOString() }
    }
  }
  return null
}

function resolveSiteForCurrency(
  currency: ReportCurrency,
  orderMetadata?: Record<string, unknown> | null
): MerchantSite {
  if (orderMetadata && orderMetadata.site === "cn_reserved") {
    return "cn_reserved"
  }
  return currency === "usd" || currency === "eur" ? "international" : "international"
}

function resolveExplicitOrDerivedOrderMerchant(
  order: SalesReportOrderInput,
  productsById: ReadonlyMap<string, { id?: string; metadata?: Record<string, unknown> | null }>
): {
  merchant_id: string
  is_single_merchant: boolean
  merchant_ids: string[]
  metadata_mismatch: boolean
} {
  const explicitId =
    order.metadata && typeof order.metadata.merchant_id === "string"
      ? order.metadata.merchant_id.trim()
      : ""
  const validExplicitId = explicitId && MERCHANT_ID_PATTERN.test(explicitId) ? explicitId : ""
  const items = (Array.isArray(order.items) ? order.items : []).filter(
    (item): item is { id: string; product_id?: string | null; quantity?: number } =>
      Boolean(item && typeof item.id === "string" && item.id.trim())
  )
  if (items.length > 0) {
    const hasKnownProduct = items.some(
      (item) => typeof item.product_id === "string" && productsById.has(item.product_id)
    )
    const derived = deriveOrderMerchantOwnership(items, productsById)
    const derivedIds =
      derived.split_ready_groups.length > 0
        ? derived.split_ready_groups.map((g) => g.merchant_id)
        : [derived.primary_merchant_id]

    if (hasKnownProduct || !derived.is_single_merchant) {
      const metadataMismatch = Boolean(
        validExplicitId &&
          (!derived.is_single_merchant || validExplicitId !== derived.primary_merchant_id)
      )
      return {
        merchant_id: derived.primary_merchant_id,
        is_single_merchant: derived.is_single_merchant,
        merchant_ids: derivedIds,
        metadata_mismatch: metadataMismatch,
      }
    }

    if (validExplicitId) {
      return {
        merchant_id: validExplicitId,
        is_single_merchant: true,
        merchant_ids: [validExplicitId],
        metadata_mismatch: false,
      }
    }
    return {
      merchant_id: derived.primary_merchant_id,
      is_single_merchant: derived.is_single_merchant,
      merchant_ids: derivedIds,
      metadata_mismatch: false,
    }
  }
  if (validExplicitId) {
    return {
      merchant_id: validExplicitId,
      is_single_merchant: true,
      merchant_ids: [validExplicitId],
      metadata_mismatch: false,
    }
  }
  return {
    merchant_id: DEFAULT_SELF_MERCHANT.merchant_id,
    is_single_merchant: true,
    merchant_ids: [DEFAULT_SELF_MERCHANT.merchant_id],
    metadata_mismatch: false,
  }
}

export function compileSalesReport({
  orders,
  refundIntents = [],
  afterSales = [],
  productsById = new Map(),
  query,
  rawFrom = null,
  rawTo = null,
}: {
  orders: ReadonlyArray<SalesReportOrderInput>
  refundIntents?: ReadonlyArray<SalesReportRefundIntentInput>
  afterSales?: ReadonlyArray<SalesReportAfterSalesInput>
  productsById?: ReadonlyMap<string, { id?: string; metadata?: Record<string, unknown> | null }>
  query: ParsedSalesReportQuery
  rawFrom?: string | null
  rawTo?: string | null
}): CompiledSalesReport {
  const intentsByPayment = new Map<
    string,
    Array<{ id: string; currency: ReportCurrency; amountMinor: bigint }>
  >()
  const seenIntentIds = new Set<string>()
  for (const intent of refundIntents) {
    if (!intent || intent.deleted_at) continue
    if (intent.status !== "succeeded") continue
    const id = typeof intent.id === "string" ? intent.id.trim() : ""
    const paymentId = typeof intent.payment_id === "string" ? intent.payment_id.trim() : ""
    const currency =
      typeof intent.currency_code === "string" ? intent.currency_code.trim().toLowerCase() : ""
    const amountRaw = typeof intent.amount_minor === "string" ? intent.amount_minor.trim() : ""
    if (!paymentId || !(REPORT_CURRENCIES as readonly string[]).includes(currency)) continue
    if (!MINOR_STRING_PATTERN.test(amountRaw)) continue
    if (id) {
      if (seenIntentIds.has(id)) continue
      seenIntentIds.add(id)
    }
    const list = intentsByPayment.get(paymentId) ?? []
    list.push({
      id,
      currency: currency as ReportCurrency,
      amountMinor: BigInt(amountRaw),
    })
    intentsByPayment.set(paymentId, list)
  }

  const completedAfterSalesByOrder = new Map<
    string,
    Array<{ id: string; currency: ReportCurrency; amountMinor: bigint; refundIntentId: string | null }>
  >()
  const seenAfterSalesIds = new Set<string>()
  for (const row of afterSales) {
    if (!row || row.status !== "completed") continue
    const id = typeof row.id === "string" ? row.id.trim() : ""
    const orderId = typeof row.order_id === "string" ? row.order_id.trim() : ""
    const currency =
      typeof row.currency_code === "string" ? row.currency_code.trim().toLowerCase() : ""
    const amountRaw =
      typeof row.requested_amount_minor === "string" ? row.requested_amount_minor.trim() : ""
    if (!orderId || !(REPORT_CURRENCIES as readonly string[]).includes(currency)) continue
    if (!MINOR_STRING_PATTERN.test(amountRaw)) continue
    if (id) {
      if (seenAfterSalesIds.has(id)) continue
      seenAfterSalesIds.add(id)
    }
    const list = completedAfterSalesByOrder.get(orderId) ?? []
    list.push({
      id,
      currency: currency as ReportCurrency,
      amountMinor: BigInt(amountRaw),
      refundIntentId:
        typeof row.refund_intent_id === "string" && row.refund_intent_id.trim()
          ? row.refund_intent_id.trim()
          : null,
    })
    completedAfterSalesByOrder.set(orderId, list)
  }

  const accByCurrency: Record<
    ReportCurrency,
    {
      orderCount: number
      canceledCount: number
      unpaidCount: number
      grossMinor: bigint
      refundedMinor: bigint
      overRefundedMinor: bigint
      buckets: Map<string, { orderCount: number; grossMinor: bigint; refundedMinor: bigint }>
      rows: SalesOrderReconciliationRow[]
    }
  > = {
    usd: {
      orderCount: 0,
      canceledCount: 0,
      unpaidCount: 0,
      grossMinor: 0n,
      refundedMinor: 0n,
      overRefundedMinor: 0n,
      buckets: new Map(),
      rows: [],
    },
    eur: {
      orderCount: 0,
      canceledCount: 0,
      unpaidCount: 0,
      grossMinor: 0n,
      refundedMinor: 0n,
      overRefundedMinor: 0n,
      buckets: new Map(),
      rows: [],
    },
  }

  const anomalies: SalesReportAnomaly[] = []
  const seenOrderIds = new Set<string>()

  for (const order of orders) {
    if (!order) continue
    const orderId = typeof order.id === "string" ? order.id.trim() : ""
    if (!orderId || seenOrderIds.has(orderId)) continue
    seenOrderIds.add(orderId)

    const rawCurrency =
      typeof order.currency_code === "string" ? order.currency_code.trim().toLowerCase() : ""
    if (!(REPORT_CURRENCIES as readonly string[]).includes(rawCurrency)) continue
    const currency = rawCurrency as ReportCurrency
    if (query.currency_code && query.currency_code !== currency) continue

    const orderSite = resolveSiteForCurrency(currency, order.metadata)
    if (query.site && query.site !== orderSite) continue

    const ts = normalizeOrderTimestampMs(order.created_at)
    if (!ts) continue
    if (query.from_ms !== null && ts.ms < query.from_ms) continue
    if (query.to_ms !== null && ts.ms > query.to_ms) continue

    const localDate = formatLocalDateInTimezone(ts.ms, query.timezone)
    if (query.from_date !== null && localDate < query.from_date) continue
    if (query.to_date !== null && localDate > query.to_date) continue

    const ownership = resolveExplicitOrDerivedOrderMerchant(order, productsById)
    if (query.merchant_id && !ownership.merchant_ids.includes(query.merchant_id)) {
      continue
    }
    if (ownership.metadata_mismatch) {
      anomalies.push({
        order_id: orderId,
        kind: "order_merchant_metadata_mismatch",
        detail: `Order ${orderId} metadata.merchant_id did not match derived line-item product ownership`,
      })
    }
    if (!ownership.is_single_merchant) {
      anomalies.push({
        order_id: orderId,
        kind: "multi_merchant_order_split",
        detail: query.merchant_id
          ? `Order ${orderId} spans multiple merchants and is excluded from single-merchant totals pending split settlement`
          : `Order ${orderId} spans multiple merchants; attributed once to platform cohort primary ${ownership.merchant_id}`,
      })
      if (query.merchant_id) {
        continue
      }
    }

    let grossCapturedMinor = 0n
    let orderPaymentRefundMinor = 0n
    const seenPaymentIds = new Set<string>()
    const seenCaptureIds = new Set<string>()
    const seenNativeRefundIds = new Set<string>()
    const countedOrderIntentIds = new Set<string>()

    for (const col of order.payment_collections ?? []) {
      for (const payment of col?.payments ?? []) {
        if (!payment || payment.canceled_at) continue
        const paymentId = typeof payment.id === "string" ? payment.id.trim() : ""
        if (paymentId) {
          if (seenPaymentIds.has(paymentId)) continue
          seenPaymentIds.add(paymentId)
        }

        for (const capture of payment.captures ?? []) {
          if (!capture) continue
          const capId = typeof capture.id === "string" ? capture.id.trim() : ""
          if (capId) {
            if (seenCaptureIds.has(capId)) continue
            seenCaptureIds.add(capId)
          }
          const val = capture.raw_amount?.value ?? capture.amount
          const parsedMinor = parseReportMajorDecimalToMinor(val)
          if (parsedMinor === 0n && val !== undefined && val !== null && !isExplicitZeroAmount(val)) {
            anomalies.push({
              order_id: orderId,
              kind: "invalid_capture_amount",
              detail: `Order ${orderId} had a non-zero capture amount failing exact minor-unit validation`,
            })
          }
          grossCapturedMinor += parsedMinor
        }

        let nativePaymentRefundMinor = 0n
        for (const refund of payment.refunds ?? []) {
          if (!refund) continue
          const status = typeof refund.status === "string" ? refund.status.toLowerCase() : ""
          if (status === "failed" || status === "canceled") continue
          const refId = typeof refund.id === "string" ? refund.id.trim() : ""
          if (refId) {
            if (seenNativeRefundIds.has(refId)) continue
            seenNativeRefundIds.add(refId)
          }
          const val = refund.raw_amount?.value ?? refund.amount
          const parsedMinor = parseReportMajorDecimalToMinor(val)
          if (parsedMinor === 0n && val !== undefined && val !== null && !isExplicitZeroAmount(val)) {
            anomalies.push({
              order_id: orderId,
              kind: "invalid_refund_amount",
              detail: `Order ${orderId} had a non-zero refund amount failing exact minor-unit validation`,
            })
          }
          nativePaymentRefundMinor += parsedMinor
        }

        let intentPaymentRefundMinor = 0n
        if (paymentId) {
          for (const intent of intentsByPayment.get(paymentId) ?? []) {
            if (intent.currency !== currency) continue
            intentPaymentRefundMinor += intent.amountMinor
            if (intent.id) countedOrderIntentIds.add(intent.id)
          }
        }

        orderPaymentRefundMinor +=
          intentPaymentRefundMinor > nativePaymentRefundMinor
            ? intentPaymentRefundMinor
            : nativePaymentRefundMinor
      }
    }

    let linkedAfterSalesMinor = 0n
    let unlinkedCompletedAfterSalesMinor = 0n
    for (const asRow of completedAfterSalesByOrder.get(orderId) ?? []) {
      if (asRow.currency !== currency) continue
      if (asRow.refundIntentId) {
        if (countedOrderIntentIds.has(asRow.refundIntentId)) {
          linkedAfterSalesMinor += asRow.amountMinor
        } else {
          anomalies.push({
            order_id: orderId,
            kind: "after_sales_unmatched_refund_intent",
            detail: `Order ${orderId} has completed after-sales ${asRow.id || "row"} referencing unsettled or unmatched refund intent`,
          })
        }
        continue
      }
      unlinkedCompletedAfterSalesMinor += asRow.amountMinor
    }

    const unlinkedPaymentRefundMinor =
      orderPaymentRefundMinor > linkedAfterSalesMinor
        ? orderPaymentRefundMinor - linkedAfterSalesMinor
        : 0n
    const unbackedAfterSalesMinor =
      unlinkedCompletedAfterSalesMinor > unlinkedPaymentRefundMinor
        ? unlinkedCompletedAfterSalesMinor - unlinkedPaymentRefundMinor
        : 0n

    const rawRefundedMinor = orderPaymentRefundMinor + unbackedAfterSalesMinor
    const acc = accByCurrency[currency]
    const isCanceled = order.status === "canceled" || Boolean(order.canceled_at)

    if (isCanceled) {
      acc.canceledCount += 1
      if (grossCapturedMinor > rawRefundedMinor) {
        anomalies.push({
          order_id: orderId,
          kind: "canceled_order_has_unrefunded_capture",
          detail: `Canceled order ${orderId} retains ${(grossCapturedMinor - rawRefundedMinor).toString()} minor units captured above settled refunds`,
        })
      }
      continue
    }

    if (grossCapturedMinor === 0n) {
      acc.unpaidCount += 1
      continue
    }

    let clampedRefundedMinor = rawRefundedMinor
    if (rawRefundedMinor > grossCapturedMinor) {
      const excess = rawRefundedMinor - grossCapturedMinor
      acc.overRefundedMinor += excess
      clampedRefundedMinor = grossCapturedMinor
      anomalies.push({
        order_id: orderId,
        kind: "refund_exceeds_capture",
        detail: `Order ${orderId} settled refunds (${rawRefundedMinor.toString()}) exceeded gross capture (${grossCapturedMinor.toString()})`,
      })
    }

    const netOrderMinor = grossCapturedMinor - clampedRefundedMinor
    const bucketKey = computeBucketKeyFromLocalDate(localDate, query.granularity)

    acc.orderCount += 1
    acc.grossMinor += grossCapturedMinor
    acc.refundedMinor += clampedRefundedMinor

    const bucket = acc.buckets.get(bucketKey) ?? {
      orderCount: 0,
      grossMinor: 0n,
      refundedMinor: 0n,
    }
    bucket.orderCount += 1
    bucket.grossMinor += grossCapturedMinor
    bucket.refundedMinor += clampedRefundedMinor
    acc.buckets.set(bucketKey, bucket)

    if (query.include_orders) {
      acc.rows.push({
        order_id: orderId,
        created_at: ts.iso,
        local_date: localDate,
        bucket_key: bucketKey,
        currency_code: currency,
        merchant_id: ownership.merchant_id,
        is_single_merchant: ownership.is_single_merchant,
        gross_captured_minor: grossCapturedMinor.toString(),
        refunded_minor: clampedRefundedMinor.toString(),
        net_sales_minor: netOrderMinor.toString(),
      })
    }
  }

  const ledgers: Record<ReportCurrency, CurrencySalesLedger> = {
    usd: emptyLedger("usd"),
    eur: emptyLedger("eur"),
  }
  const active_currencies: ReportCurrency[] = []

  for (const currency of REPORT_CURRENCIES) {
    if (query.currency_code && query.currency_code !== currency) {
      continue
    }
    const acc = accByCurrency[currency]
    const netMinor = acc.grossMinor - acc.refundedMinor
    const aovMinor =
      acc.orderCount > 0 ? roundHalfUpDiv(acc.grossMinor, BigInt(acc.orderCount)) : 0n
    const sortedBuckets: SalesTimeBucket[] = [...acc.buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([bucket_key, b]) => {
        const bucketNet = b.grossMinor - b.refundedMinor
        const bucketAov =
          b.orderCount > 0 ? roundHalfUpDiv(b.grossMinor, BigInt(b.orderCount)) : 0n
        return {
          bucket_key,
          order_count: b.orderCount,
          gross_captured_minor: b.grossMinor.toString(),
          refunded_minor: b.refundedMinor.toString(),
          net_sales_minor: bucketNet.toString(),
          average_order_value_minor: bucketAov.toString(),
          refund_rate_bps: computeRefundRateBps(b.refundedMinor, b.grossMinor),
        }
      })

    const sortedOrders = [...acc.rows]
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.order_id.localeCompare(b.order_id))
      .slice(0, MAX_RECONCILIATION_ORDERS)

    ledgers[currency] = {
      currency_code: currency,
      order_count: acc.orderCount,
      canceled_order_count: acc.canceledCount,
      unpaid_order_count: acc.unpaidCount,
      gross_captured_minor: acc.grossMinor.toString(),
      refunded_minor: acc.refundedMinor.toString(),
      net_sales_minor: netMinor.toString(),
      over_refunded_minor: acc.overRefundedMinor.toString(),
      average_order_value_minor: aovMinor.toString(),
      refund_rate_bps: computeRefundRateBps(acc.refundedMinor, acc.grossMinor),
      buckets: sortedBuckets,
      reconciliation_orders: sortedOrders,
    }

    if (acc.orderCount > 0 || acc.canceledCount > 0 || acc.unpaidCount > 0) {
      active_currencies.push(currency)
    }
  }

  return {
    attribution: "order_cohort",
    granularity: query.granularity,
    timezone: query.timezone,
    filters: {
      from: rawFrom ?? query.from_date,
      to: rawTo ?? query.to_date,
      currency_code: query.currency_code,
      merchant_id: query.merchant_id,
      site: query.site,
    },
    ledgers,
    active_currencies,
    anomalies,
  }
}
