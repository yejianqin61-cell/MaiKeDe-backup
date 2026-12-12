import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { MEMBER_MARKETING_MODULE } from "../../../modules/member-marketing"
import type MemberMarketingModuleService from "../../../modules/member-marketing/service"

const TAG_RE = /^[a-z0-9][a-z0-9:_-]{1,63}$/
const HANDLE_RE = /^[a-z0-9][a-z0-9-_]{0,127}$/i

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function validateRecommendationRuleBody(body: unknown):
  | {
      value: {
        target_tag: string
        title_en: string
        title_zh: string
        subtitle_en: string | null
        subtitle_zh: string | null
        product_handles: string[]
        show_custom_inquiry_cta: boolean
        priority: number
        is_active: boolean
      }
    }
  | { error: string } {
  if (!isPlainRecord(body)) return { error: "Recommendation rule must be an object" }
  const allowed = new Set([
    "target_tag",
    "title_en",
    "title_zh",
    "subtitle_en",
    "subtitle_zh",
    "product_handles",
    "show_custom_inquiry_cta",
    "priority",
    "is_active",
  ])
  for (const k of Object.keys(body)) {
    if (!allowed.has(k)) return { error: `Unexpected field: ${k}` }
  }
  const tag = typeof body.target_tag === "string" ? body.target_tag.trim().toLowerCase() : ""
  if (!TAG_RE.test(tag)) return { error: "Invalid target_tag" }

  const titleEn = typeof body.title_en === "string" ? body.title_en.replace(/\s+/g, " ").trim() : ""
  const titleZh = typeof body.title_zh === "string" ? body.title_zh.replace(/\s+/g, " ").trim() : ""
  if (!titleEn || titleEn.length > 160 || !titleZh || titleZh.length > 160) {
    return { error: "Both title_en and title_zh are required (max 160 chars)" }
  }
  const subEn =
    body.subtitle_en === undefined || body.subtitle_en === null || body.subtitle_en === ""
      ? null
      : typeof body.subtitle_en === "string"
        ? body.subtitle_en.replace(/\s+/g, " ").trim().slice(0, 300)
        : "invalid"
  const subZh =
    body.subtitle_zh === undefined || body.subtitle_zh === null || body.subtitle_zh === ""
      ? null
      : typeof body.subtitle_zh === "string"
        ? body.subtitle_zh.replace(/\s+/g, " ").trim().slice(0, 300)
        : "invalid"
  if (subEn === "invalid" || subZh === "invalid") return { error: "Invalid subtitle" }

  if (!Array.isArray(body.product_handles) || body.product_handles.length === 0 || body.product_handles.length > 24) {
    return { error: "product_handles must contain 1 to 24 valid handles" }
  }
  const handles: string[] = []
  const seen = new Set<string>()
  for (let i = 0; i < body.product_handles.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(body.product_handles, i)) {
      return { error: "Sparse product_handles array is invalid" }
    }
    const h = body.product_handles[i]
    if (typeof h !== "string" || !HANDLE_RE.test(h.trim())) {
      return { error: "Invalid product handle in product_handles" }
    }
    const norm = h.trim()
    if (!seen.has(norm)) {
      seen.add(norm)
      handles.push(norm)
    }
  }

  const showCta = body.show_custom_inquiry_cta === undefined ? tag === "enterprise_buyer" : body.show_custom_inquiry_cta
  if (typeof showCta !== "boolean") return { error: "show_custom_inquiry_cta must be a boolean" }

  const priority = body.priority === undefined ? 0 : body.priority
  if (typeof priority !== "number" || !Number.isSafeInteger(priority) || priority < -1000 || priority > 1000) {
    return { error: "priority must be an integer between -1000 and 1000" }
  }
  const isActive = body.is_active === undefined ? true : body.is_active
  if (typeof isActive !== "boolean") return { error: "is_active must be a boolean" }

  return {
    value: {
      target_tag: tag,
      title_en: titleEn,
      title_zh: titleZh,
      subtitle_en: subEn,
      subtitle_zh: subZh,
      product_handles: handles,
      show_custom_inquiry_cta: showCta,
      priority,
      is_active: isActive,
    },
  }
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
  const rules = await service.listTagRecommendationRules({}, { take: 100, order: { priority: "DESC" } })
  res.json({ rules, count: rules.length })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const validated = validateRecommendationRuleBody(req.body)
  if ("error" in validated) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, validated.error)
  }
  const service = req.scope.resolve<MemberMarketingModuleService>(MEMBER_MARKETING_MODULE)
  const rule = await service.createTagRecommendationRules(validated.value as never)
  res.status(201).json({ rule })
}
