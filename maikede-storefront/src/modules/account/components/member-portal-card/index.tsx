"use client"

import { Badge, Button, Heading, Input, Label, Text } from "@medusajs/ui"
import { FormEvent, useCallback, useEffect, useRef, useState } from "react"
import { safeStorefrontHref, StoreLocale } from "../../../../lib/util/bilingual"

type RecommendationPayload = {
  segment: "enterprise" | "individual" | "guest"
  matched_tags: string[]
  title_en: string
  title_zh: string
  subtitle_en: string
  subtitle_zh: string
  show_custom_inquiry_cta: boolean
  inquiry_entry_href: string
  product_handles: string[]
}

type CouponPreviewResult = {
  coupon_id: string
  code: string
  kind: string
  subtotal_minor: number
  discount_minor: number
  net_payable_minor: number
}

const HUNDRED = BigInt(100)

function formatCents(minor: number, currency: string): string {
  const safe = BigInt(Math.max(0, Math.trunc(minor)))
  return `${currency.toUpperCase()} ${(safe / HUNDRED).toString()}.${(safe % HUNDRED).toString().padStart(2, "0")}`
}

const copy = {
  en: {
    personaHeading: "Member persona & tailored sourcing",
    enterpriseCta: "Launch enterprise custom inquiry →",
    recommendedHandles: "Recommended catalog handles:",
    couponHeading: "Verify member coupon eligibility",
    couponInputLabel: "Coupon code (e.g. WELCOME10 / SAVE15)",
    couponCheckBtn: "Verify coupon",
    couponAppliedPrefix: "Eligible discount:",
    couponErr: "Coupon is not applicable, expired, or restricted to new buyers.",
  },
  zh: {
    personaHeading: "会员画像与专属服务",
    enterpriseCta: "发起企业定制询价 →",
    recommendedHandles: "专属推荐商品标识：",
    couponHeading: "核验优惠券可用金额",
    couponInputLabel: "优惠券码（如 WELCOME10 / SAVE15）",
    couponCheckBtn: "试算优惠",
    couponAppliedPrefix: "可减免金额：",
    couponErr: "该优惠券不可用、已过期、未满门槛或仅限首单新客。",
  },
} as const

export default function MemberPortalCard({
  locale = "en",
  sampleSubtotalMinor = 12000,
  currencyCode = "usd",
  apiBaseUrl,
  publishableKey,
}: {
  locale?: StoreLocale
  sampleSubtotalMinor?: number
  currencyCode?: "usd" | "eur"
  apiBaseUrl?: string
  publishableKey?: string
}) {
  const t = copy[locale]
  const envBase =
    typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_MEDUSA_BACKEND_URL : undefined
  const envKey =
    typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY : undefined
  const resolvedBase = (apiBaseUrl ?? envBase ?? "").replace(/\/+$/, "")
  const resolvedKey = publishableKey ?? envKey ?? ""

  const [rec, setRec] = useState<RecommendationPayload | null>(null)
  const [couponCode, setCouponCode] = useState("")
  const [couponPreview, setCouponPreview] = useState<CouponPreviewResult | null>(null)
  const [couponError, setCouponError] = useState<string | null>(null)
  const [checkingCoupon, setCheckingCoupon] = useState(false)

  const loadEpochRef = useRef(0)
  const couponBusyRef = useRef(false)

  const buildHeaders = useCallback(
    (json = false): Record<string, string> => ({
      ...(resolvedKey ? { "x-publishable-api-key": resolvedKey } : {}),
      ...(json ? { "Content-Type": "application/json" } : {}),
    }),
    [resolvedKey]
  )

  const loadRecommendations = useCallback(async () => {
    const version = ++loadEpochRef.current
    try {
      const response = await fetch(`${resolvedBase}/store/recommendations`, {
        method: "GET",
        headers: buildHeaders(),
        credentials: "include",
        cache: "no-store",
      })
      if (version !== loadEpochRef.current) return
      if (response.status === 401 || response.status === 403) {
        setRec(null)
        setCouponPreview(null)
        return
      }
      if (!response.ok) return
      const payload = (await response.json()) as RecommendationPayload
      if (version !== loadEpochRef.current) return
      setRec(payload)
    } catch {
      if (version !== loadEpochRef.current) return
    }
  }, [buildHeaders, resolvedBase])

  useEffect(() => {
    void loadRecommendations()
  }, [loadRecommendations])

  const handleCheckCoupon = async (event: FormEvent) => {
    event.preventDefault()
    if (couponBusyRef.current) return
    setCouponError(null)
    setCouponPreview(null)

    const cleanCode = couponCode.trim().toUpperCase()
    if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(cleanCode)) {
      setCouponError(t.couponErr)
      return
    }

    couponBusyRef.current = true
    setCheckingCoupon(true)
    try {
      const response = await fetch(`${resolvedBase}/store/coupons/redeem`, {
        method: "POST",
        headers: buildHeaders(true),
        credentials: "include",
        body: JSON.stringify({
          code: cleanCode,
          currency_code: currencyCode,
          dry_run: true,
          lines: [
            {
              line_item_id: "sample_line_1",
              quantity: 1,
              unit_price_minor: sampleSubtotalMinor,
            },
          ],
        }),
      })
      if (response.status === 401 || response.status === 403) {
        loadEpochRef.current += 1
        setRec(null)
        setCouponPreview(null)
        setCouponError(t.couponErr)
        return
      }
      if (!response.ok) {
        setCouponError(t.couponErr)
        return
      }
      const data = (await response.json()) as { evaluation?: CouponPreviewResult }
      if (data.evaluation) {
        setCouponPreview(data.evaluation)
      }
    } catch {
      setCouponError(t.couponErr)
    } finally {
      couponBusyRef.current = false
      setCheckingCoupon(false)
    }
  }

  const title = rec ? (locale === "zh" ? rec.title_zh : rec.title_en) : ""
  const subtitle = rec ? (locale === "zh" ? rec.subtitle_zh : rec.subtitle_en) : ""
  const inquiryHref = rec ? safeStorefrontHref(rec.inquiry_entry_href, "/store") : "/store"

  return (
    <div
      className="my-6 rounded-lg border border-ui-border-base bg-ui-bg-subtle p-6 flex flex-col gap-6"
      data-testid="member-portal-card"
    >
      <div className="flex flex-col gap-2">
        <Heading level="h2" className="text-lg">
          {t.personaHeading}
        </Heading>
        {rec && (
          <>
            <div className="flex flex-wrap gap-1.5" data-testid="member-tags">
              {rec.matched_tags.map((tag) => (
                <Badge key={tag} color={tag === "enterprise_buyer" ? "blue" : "grey"}>
                  {tag}
                </Badge>
              ))}
            </div>
            <Text className="font-semibold text-ui-fg-base" data-testid="rec-headline">
              {title}
            </Text>
            <Text className="text-sm text-ui-fg-subtle">{subtitle}</Text>
            {rec.product_handles.length > 0 && (
              <Text className="text-xs text-ui-fg-subtle" data-testid="rec-handles">
                {t.recommendedHandles} {rec.product_handles.join(", ")}
              </Text>
            )}
            {rec.show_custom_inquiry_cta && (
              <div className="pt-1">
                <a
                  href={inquiryHref}
                  className="inline-block rounded bg-ui-fg-base px-4 py-2 text-sm font-medium text-ui-bg-base"
                  data-testid="enterprise-inquiry-cta"
                >
                  {t.enterpriseCta}
                </a>
              </div>
            )}
          </>
        )}
      </div>

      <form
        onSubmit={(event) => void handleCheckCoupon(event)}
        className="flex flex-col gap-2 border-t border-ui-border-base pt-4"
        data-testid="member-coupon-form"
      >
        <Heading level="h3" className="text-sm font-semibold">
          {t.couponHeading}
        </Heading>
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="portal-coupon-code">{t.couponInputLabel}</Label>
            <Input
              id="portal-coupon-code"
              data-testid="portal-coupon-input"
              value={couponCode}
              onChange={(event) => setCouponCode(event.target.value)}
            />
          </div>
          <Button
            type="submit"
            size="small"
            disabled={checkingCoupon}
            isLoading={checkingCoupon}
            data-testid="portal-coupon-submit"
          >
            {t.couponCheckBtn}
          </Button>
        </div>
        {couponPreview && (
          <Text className="text-sm text-ui-fg-interactive" data-testid="portal-coupon-result">
            {t.couponAppliedPrefix} {formatCents(couponPreview.discount_minor, currencyCode)} →{" "}
            {formatCents(couponPreview.net_payable_minor, currencyCode)}
          </Text>
        )}
        {couponError && (
          <Text role="alert" className="text-sm text-ui-fg-error" data-testid="portal-coupon-error">
            {couponError}
          </Text>
        )}
      </form>
    </div>
  )
}
