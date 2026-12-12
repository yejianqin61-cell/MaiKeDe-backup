export const SELF_MERCHANT_ID = "merch_maikede_self"
export const SELF_MERCHANT_CODE = "maikede-dilee-self"

export type MerchantDescriptor = {
  merchant_id: string
  merchant_code: string
  merchant_name_en: string
  merchant_name_zh: string
  is_self_operated: boolean
}

export const DEFAULT_SELF_MERCHANT: MerchantDescriptor = Object.freeze({
  merchant_id: SELF_MERCHANT_ID,
  merchant_code: SELF_MERCHANT_CODE,
  merchant_name_en: "MaikeDe & Dilee Self-Operated",
  merchant_name_zh: "迈科德·迪礼自营",
  is_self_operated: true,
})

export type MerchantSite = "international" | "cn_reserved"

export const MERCHANT_ID_PATTERN = /^merch_[a-z0-9][a-z0-9_-]{2,63}$/
export const MERCHANT_CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{2,63}$/

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function sanitizeMerchantLabel(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()
  return cleaned ? cleaned.slice(0, 120) : fallback
}

export function resolveProductMerchant(product: {
  id?: string
  metadata?: Record<string, unknown> | null
} | null | undefined): MerchantDescriptor {
  const meta = isPlainRecord(product?.metadata) ? product.metadata : undefined
  const rawId = typeof meta?.merchant_id === "string" ? meta.merchant_id.trim() : ""
  const rawCode = typeof meta?.merchant_code === "string" ? meta.merchant_code.trim() : ""
  if (rawId && MERCHANT_ID_PATTERN.test(rawId) && rawId !== SELF_MERCHANT_ID) {
    return {
      merchant_id: rawId,
      merchant_code: rawCode && MERCHANT_CODE_PATTERN.test(rawCode) ? rawCode : rawId,
      merchant_name_en: sanitizeMerchantLabel(meta?.merchant_name_en, rawId),
      merchant_name_zh: sanitizeMerchantLabel(meta?.merchant_name_zh, rawId),
      is_self_operated: false,
    }
  }
  return { ...DEFAULT_SELF_MERCHANT }
}

export function stampSelfMerchantMetadata(
  existingMetadata: Record<string, unknown> | null | undefined
): { metadata: Record<string, unknown>; changed: boolean } {
  const base = isPlainRecord(existingMetadata) ? { ...existingMetadata } : {}
  const resolved = resolveProductMerchant({ metadata: base })
  const alreadyStamped =
    base.merchant_id === resolved.merchant_id &&
    base.merchant_code === resolved.merchant_code &&
    base.merchant_name_en === resolved.merchant_name_en &&
    base.merchant_name_zh === resolved.merchant_name_zh &&
    base.is_self_operated === resolved.is_self_operated

  if (alreadyStamped) {
    return { metadata: base, changed: false }
  }

  return {
    changed: true,
    metadata: {
      ...base,
      merchant_id: resolved.merchant_id,
      merchant_code: resolved.merchant_code,
      merchant_name_en: resolved.merchant_name_en,
      merchant_name_zh: resolved.merchant_name_zh,
      is_self_operated: resolved.is_self_operated,
    },
  }
}

export type OrderLineLike = {
  id: string
  product_id?: string | null
  quantity?: number
}

export type MerchantSplitGroup = {
  merchant_id: string
  merchant_code: string
  item_ids: string[]
}

export function deriveOrderMerchantOwnership(
  items: ReadonlyArray<OrderLineLike | null | undefined>,
  productsById: ReadonlyMap<string, { id?: string; metadata?: Record<string, unknown> | null }>
): {
  primary_merchant_id: string
  primary_merchant_code: string
  split_ready_groups: MerchantSplitGroup[]
  is_single_merchant: boolean
} {
  const grouped = new Map<string, MerchantSplitGroup>()
  for (const item of items) {
    if (!item || typeof item.id !== "string" || !item.id.trim()) continue
    const product = item.product_id ? productsById.get(item.product_id) : undefined
    const merchant = resolveProductMerchant(product)
    const existing = grouped.get(merchant.merchant_id)
    if (existing) {
      existing.item_ids.push(item.id)
    } else {
      grouped.set(merchant.merchant_id, {
        merchant_id: merchant.merchant_id,
        merchant_code: merchant.merchant_code,
        item_ids: [item.id],
      })
    }
  }

  if (grouped.size === 0) {
    return {
      primary_merchant_id: DEFAULT_SELF_MERCHANT.merchant_id,
      primary_merchant_code: DEFAULT_SELF_MERCHANT.merchant_code,
      split_ready_groups: [],
      is_single_merchant: true,
    }
  }

  const groups = [...grouped.values()].sort((a, b) =>
    a.merchant_id.localeCompare(b.merchant_id)
  )
  return {
    primary_merchant_id: groups[0].merchant_id,
    primary_merchant_code: groups[0].merchant_code,
    split_ready_groups: groups,
    is_single_merchant: groups.length === 1,
  }
}

export function buildOrderMerchantMetadata(
  existingMetadata: Record<string, unknown> | null | undefined,
  items: ReadonlyArray<OrderLineLike | null | undefined>,
  productsById: ReadonlyMap<string, { id?: string; metadata?: Record<string, unknown> | null }>
): { metadata: Record<string, unknown>; changed: boolean } {
  const base = isPlainRecord(existingMetadata) ? { ...existingMetadata } : {}
  const ownership = deriveOrderMerchantOwnership(items, productsById)
  const serializedGroups = JSON.stringify(ownership.split_ready_groups)
  const existingGroups = JSON.stringify(base.merchant_groups ?? null)

  if (
    base.merchant_id === ownership.primary_merchant_id &&
    base.merchant_code === ownership.primary_merchant_code &&
    base.is_single_merchant === ownership.is_single_merchant &&
    existingGroups === serializedGroups
  ) {
    return { metadata: base, changed: false }
  }

  return {
    changed: true,
    metadata: {
      ...base,
      merchant_id: ownership.primary_merchant_id,
      merchant_code: ownership.primary_merchant_code,
      is_single_merchant: ownership.is_single_merchant,
      merchant_groups: ownership.split_ready_groups,
    },
  }
}
