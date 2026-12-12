export const SITE_OP_TYPES = ["banner", "category_rec", "topic"] as const
export type SiteOpType = (typeof SITE_OP_TYPES)[number]

export const SITE_OP_ID_PATTERN = /^sops_[A-Za-z0-9]{1,64}$/
const CATEGORY_HANDLE_PATTERN = /^[a-z0-9][a-z0-9-_]{0,127}$/i
const ISO_DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/

export type ValidatedSiteOpCreate = {
  type: SiteOpType
  title_en: string | null
  title_zh: string | null
  subtitle_en: string | null
  subtitle_zh: string | null
  image_url: string | null
  link_url: string | null
  category_handle: string | null
  start_at: Date | null
  end_at: Date | null
  is_active: boolean
  sort_order: number
}

export type SiteOpRecordLike = {
  id: string
  type: string
  title_en?: string | null
  title_zh?: string | null
  subtitle_en?: string | null
  subtitle_zh?: string | null
  image_url?: string | null
  link_url?: string | null
  category_handle?: string | null
  start_at?: Date | string | null
  end_at?: Date | string | null
  is_active?: boolean
  sort_order?: number
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const UNSAFE_URL_CHAR_RE = /[\s\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\\]/

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

export function parseIsoTimestamp(raw: unknown): Date | null | "invalid" {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== "string") return "invalid"
  const trimmed = raw.trim()
  if (!trimmed) return null
  const match = ISO_DATETIME_PATTERN.exec(trimmed)
  if (!match) return "invalid"
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] ? Number(match[6]) : 0
  if (year < 1970) return "invalid"
  if (month < 1 || month > 12) return "invalid"
  if (day < 1 || day > daysInMonth(year, month)) return "invalid"
  if (hour > 23 || minute > 59 || second > 59) return "invalid"
  if (match[8] !== "Z") {
    const sign = match[9]
    const offHour = Number(match[10])
    const offMin = Number(match[11])
    if (offMin > 59 || offHour > 14 || (offHour === 14 && offMin > 0)) return "invalid"
    if (sign === "-" && offHour === 0 && offMin === 0) return "invalid"
  }
  const parsed = new Date(trimmed)
  return Number.isNaN(parsed.getTime()) ? "invalid" : parsed
}

export function isSafeSiteOpUrl(value: string, maxLength: number): boolean {
  if (typeof value !== "string" || !value || value.length > maxLength) return false
  if (UNSAFE_URL_CHAR_RE.test(value) || value !== value.trim()) return false
  if (value.startsWith("/")) {
    if (value.startsWith("//")) return false
    const pathPart = value.split(/[?#]/)[0]
    return !/(?:^|\/)\.\.(?:\/|$)/.test(pathPart)
  }
  try {
    const parsed = new URL(value)
    return (
      parsed.protocol === "https:" &&
      Boolean(parsed.hostname) &&
      !parsed.hostname.endsWith(".") &&
      !parsed.username &&
      !parsed.password
    )
  } catch {
    return false
  }
}

function normalizeOptionalText(raw: unknown, maxLength: number): string | null | "invalid" {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== "string") return "invalid"
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw)) return "invalid"
  const collapsed = raw.replace(/\s+/g, " ").trim()
  if (!collapsed) return null
  if (collapsed.length > maxLength) return "invalid"
  return collapsed
}

function normalizeOptionalUrl(raw: unknown, maxLength: number): string | null | "invalid" {
  if (raw === null || raw === undefined || raw === "") return null
  if (typeof raw !== "string") return "invalid"
  const trimmed = raw.trim()
  if (!trimmed) return null
  return isSafeSiteOpUrl(trimmed, maxLength) ? trimmed : "invalid"
}

function normalizeCategoryHandle(raw: unknown): string | null | "invalid" {
  if (raw === null || raw === undefined || raw === "") return null
  if (typeof raw !== "string") return "invalid"
  const trimmed = raw.trim()
  if (!trimmed) return null
  return CATEGORY_HANDLE_PATTERN.test(trimmed) ? trimmed : "invalid"
}

const ALLOWED_FIELDS = new Set([
  "type",
  "title_en",
  "title_zh",
  "subtitle_en",
  "subtitle_zh",
  "image_url",
  "link_url",
  "category_handle",
  "start_at",
  "end_at",
  "is_active",
  "sort_order",
])

export function validateSiteOpCreate(
  body: unknown
): { value: ValidatedSiteOpCreate } | { error: string } {
  if (!isPlainRecord(body)) return { error: "Invalid site operation payload" }
  for (const key of Object.keys(body)) {
    if (!ALLOWED_FIELDS.has(key)) return { error: `Unexpected field: ${key}` }
  }
  if (typeof body.type !== "string" || !(SITE_OP_TYPES as readonly string[]).includes(body.type)) {
    return { error: "type must be banner, category_rec or topic" }
  }
  const title_en = normalizeOptionalText(body.title_en, 200)
  const title_zh = normalizeOptionalText(body.title_zh, 200)
  const subtitle_en = normalizeOptionalText(body.subtitle_en, 500)
  const subtitle_zh = normalizeOptionalText(body.subtitle_zh, 500)
  if ([title_en, title_zh, subtitle_en, subtitle_zh].includes("invalid")) {
    return { error: "Invalid title or subtitle text" }
  }
  if (!title_en && !title_zh) {
    return { error: "At least one localized title is required" }
  }
  const image_url = normalizeOptionalUrl(body.image_url, 1024)
  const link_url = normalizeOptionalUrl(body.link_url, 512)
  if (image_url === "invalid" || link_url === "invalid") {
    return { error: "URLs must be relative store paths or https:// addresses" }
  }
  const category_handle = normalizeCategoryHandle(body.category_handle)
  if (category_handle === "invalid") {
    return { error: "Invalid category_handle format" }
  }
  if (body.type === "category_rec" && !category_handle && !link_url) {
    return { error: "category_rec requires category_handle or link_url" }
  }
  const start_at = parseIsoTimestamp(body.start_at)
  const end_at = parseIsoTimestamp(body.end_at)
  if (start_at === "invalid" || end_at === "invalid") {
    return { error: "start_at and end_at must be valid ISO-8601 UTC timestamps" }
  }
  if (start_at && end_at && start_at.getTime() >= end_at.getTime()) {
    return { error: "start_at must be earlier than end_at" }
  }
  const is_active = body.is_active === undefined ? true : body.is_active
  if (typeof is_active !== "boolean") {
    return { error: "is_active must be a boolean" }
  }
  const sort_order = body.sort_order === undefined ? 0 : body.sort_order
  if (
    typeof sort_order !== "number" ||
    !Number.isSafeInteger(sort_order) ||
    sort_order < -10_000 ||
    sort_order > 10_000
  ) {
    return { error: "sort_order must be an integer between -10000 and 10000" }
  }
  return {
    value: {
      type: body.type as SiteOpType,
      title_en: title_en as string | null,
      title_zh: title_zh as string | null,
      subtitle_en: subtitle_en as string | null,
      subtitle_zh: subtitle_zh as string | null,
      image_url: image_url as string | null,
      link_url: link_url as string | null,
      category_handle: category_handle as string | null,
      start_at,
      end_at,
      is_active,
      sort_order,
    },
  }
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

export function validateSiteOpUpdate(
  existing: SiteOpRecordLike,
  patch: unknown
): { value: ValidatedSiteOpCreate } | { error: string } {
  if (!isPlainRecord(patch) || Object.keys(patch).length === 0) {
    return { error: "Update payload must be a non-empty object" }
  }
  for (const key of Object.keys(patch)) {
    if (!ALLOWED_FIELDS.has(key)) return { error: `Unexpected field: ${key}` }
  }
  const merged: Record<string, unknown> = {
    type: "type" in patch ? patch.type : existing.type,
    title_en: "title_en" in patch ? patch.title_en : (existing.title_en ?? null),
    title_zh: "title_zh" in patch ? patch.title_zh : (existing.title_zh ?? null),
    subtitle_en: "subtitle_en" in patch ? patch.subtitle_en : (existing.subtitle_en ?? null),
    subtitle_zh: "subtitle_zh" in patch ? patch.subtitle_zh : (existing.subtitle_zh ?? null),
    image_url: "image_url" in patch ? patch.image_url : (existing.image_url ?? null),
    link_url: "link_url" in patch ? patch.link_url : (existing.link_url ?? null),
    category_handle:
      "category_handle" in patch ? patch.category_handle : (existing.category_handle ?? null),
    start_at: "start_at" in patch ? patch.start_at : toIsoOrNull(existing.start_at),
    end_at: "end_at" in patch ? patch.end_at : toIsoOrNull(existing.end_at),
    is_active: "is_active" in patch ? patch.is_active : Boolean(existing.is_active),
    sort_order:
      "sort_order" in patch
        ? patch.sort_order
        : typeof existing.sort_order === "number"
          ? existing.sort_order
          : 0,
  }
  return validateSiteOpCreate(merged)
}

export function parseAdminSiteOpsQuery(
  query: unknown
): { value: { limit: number; offset: number; type?: SiteOpType } } | { error: string } {
  if (query !== undefined && query !== null && !isPlainRecord(query)) {
    return { error: "Invalid query parameters" }
  }
  const source = isPlainRecord(query) ? query : {}
  let limit = 50
  let offset = 0
  if (source.limit !== undefined) {
    if (typeof source.limit !== "string" && typeof source.limit !== "number") {
      return { error: "Invalid limit" }
    }
    const text = String(source.limit)
    if (!/^[1-9]\d{0,2}$/.test(text)) return { error: "Invalid limit" }
    limit = Number(text)
    if (limit < 1 || limit > 100) return { error: "limit must be between 1 and 100" }
  }
  if (source.offset !== undefined) {
    if (typeof source.offset !== "string" && typeof source.offset !== "number") {
      return { error: "Invalid offset" }
    }
    const text = String(source.offset)
    if (!/^(?:0|[1-9]\d{0,5})$/.test(text)) return { error: "Invalid offset" }
    offset = Number(text)
  }
  let type: SiteOpType | undefined
  if (source.type !== undefined && source.type !== "") {
    if (typeof source.type !== "string" || !(SITE_OP_TYPES as readonly string[]).includes(source.type)) {
      return { error: "Invalid site_op type filter" }
    }
    type = source.type as SiteOpType
  }
  return { value: { limit, offset, ...(type ? { type } : {}) } }
}

export function filterActiveSiteOps(
  items: ReadonlyArray<SiteOpRecordLike>,
  nowMs = Date.now(),
  filters: { type?: SiteOpType; category_handle?: string } = {}
) {
  if (!Number.isFinite(nowMs)) return []
  return items
    .filter((item) => {
      if (!item.is_active) return false
      if (!(SITE_OP_TYPES as readonly string[]).includes(item.type)) return false
      if (filters.type && item.type !== filters.type) return false
      if (
        filters.category_handle &&
        (item.category_handle ?? "").toLowerCase() !== filters.category_handle.toLowerCase()
      ) {
        return false
      }
      if (item.start_at !== null && item.start_at !== undefined) {
        const startMs = new Date(item.start_at).getTime()
        if (Number.isNaN(startMs) || startMs > nowMs) return false
      }
      if (item.end_at !== null && item.end_at !== undefined) {
        const endMs = new Date(item.end_at).getTime()
        if (Number.isNaN(endMs) || nowMs >= endMs) return false
      }
      if (item.link_url && !isSafeSiteOpUrl(item.link_url, 512)) return false
      if (item.image_url && !isSafeSiteOpUrl(item.image_url, 1024)) return false
      return true
    })
    .sort((left, right) => {
      const leftOrder = typeof left.sort_order === "number" ? left.sort_order : 0
      const rightOrder = typeof right.sort_order === "number" ? right.sort_order : 0
      if (leftOrder !== rightOrder) return leftOrder - rightOrder
      return String(left.id).localeCompare(String(right.id))
    })
    .map(toPublicSiteOp)
}

export function toPublicSiteOp(item: SiteOpRecordLike) {
  const rawCategory = typeof item.category_handle === "string" ? item.category_handle.trim() : ""
  return {
    id: item.id,
    type: item.type as SiteOpType,
    title_en: item.title_en ?? null,
    title_zh: item.title_zh ?? null,
    subtitle_en: item.subtitle_en ?? null,
    subtitle_zh: item.subtitle_zh ?? null,
    image_url: item.image_url && isSafeSiteOpUrl(item.image_url, 1024) ? item.image_url : null,
    link_url: item.link_url && isSafeSiteOpUrl(item.link_url, 512) ? item.link_url : null,
    category_handle: rawCategory && CATEGORY_HANDLE_PATTERN.test(rawCategory) ? rawCategory : null,
    sort_order: typeof item.sort_order === "number" ? item.sort_order : 0,
  }
}
