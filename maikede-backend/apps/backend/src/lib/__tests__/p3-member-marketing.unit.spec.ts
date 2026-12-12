import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { requireOwnCustomer } from "../../api/auth/customer-author"
import {
  DEFAULT_MEMBER_PROFILE_POLICY,
  deriveCustomerTags,
  readCompatibleCustomerProfile,
  sanitizeCsvCell,
  serializeCustomerProfilesToCsv,
  validateCustomerProfileSubmission,
} from "../customer-tags"
import {
  allocateCouponDiscountAcrossLines,
  evaluateCouponApplication,
  validateCouponCreatePayload,
} from "../coupon-engine"
import { GET as getAdminMemberPolicy, POST as postAdminMemberPolicy } from "../../api/admin/member-policy/route"
import {
  GET as getStoreCustomerProfile,
  POST as postStoreCustomerProfile,
} from "../../api/store/customers/me/profile/route"
import { GET as getAdminCustomerProfiles } from "../../api/admin/customers/profiles/route"
import { GET as exportAdminCustomerCsv } from "../../api/admin/customers/profiles/export/route"
import { POST as postAdminRecommendation } from "../../api/admin/recommendations/route"
import { GET as getStoreRecommendations } from "../../api/store/recommendations/route"
import { POST as postAdminCoupon } from "../../api/admin/coupons/route"
import { POST as postStoreCouponRedeem } from "../../api/store/coupons/redeem/route"
import { MEMBER_MARKETING_MODULE } from "../../modules/member-marketing"

function mockResponse() {
  const headers: Record<string, string> = {}
  let statusCode = 200
  let payload: any = null
  return {
    headers,
    getStatus: () => statusCode,
    getBody: () => payload,
    setHeader(name: string, val: string) {
      headers[name.toLowerCase()] = val
    },
    status(code: number) {
      statusCode = code
      return this
    },
    json(data: unknown) {
      payload = data
      return this
    },
    send(data: unknown) {
      payload = data
      return this
    },
  }
}

describe("Phase P3 member profile policy, deterministic persona tags, recommendations and coupons", () => {
  it("enforces configurable registration required fields, reads legacy missing metadata safely, and recomputes system tags without duplicates", async () => {
    const legacy = readCompatibleCustomerProfile({ phone: null, metadata: null })
    expect(legacy.account_type).toBe("individual")
    expect(legacy.legacy_incomplete).toBe(true)
    expect(legacy.tags).toEqual(["individual_buyer"])

    expect(
      "error" in
        validateCustomerProfileSubmission(
          {
            account_type: "enterprise",
            purchase_purpose: "enterprise_procurement",
            privacy_consent_accepted: true,
          },
          DEFAULT_MEMBER_PROFILE_POLICY
        )
    ).toBe(true)

    expect(
      "error" in
        validateCustomerProfileSubmission(
          {
            account_type: "individual",
            purchase_purpose: "personal_retail",
            privacy_consent_accepted: false,
          },
          DEFAULT_MEMBER_PROFILE_POLICY
        )
    ).toBe(true)

    const initialTags = deriveCustomerTags({
      existingTags: ["vip:gold", "individual_buyer", "region:us"],
      metadata: {
        account_type: "enterprise",
        company_name: "Dilee Hospitality Group",
        sales_domain: "umbrellas",
        purchase_purpose: "enterprise_procurement",
        country_code: "de",
      },
    })
    expect(initialTags).toEqual([
      "domain:umbrellas",
      "enterprise_buyer",
      "purpose:enterprise_procurement",
      "region:de",
      "vip:gold",
    ])
    expect(initialTags).not.toContain("individual_buyer")
    expect(initialTags).not.toContain("region:us")

    expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe("\"'=CMD|' /C calc'!A0\"")
    expect(sanitizeCsvCell("  +SUM(A1:A2)")).toBe("\"'  +SUM(A1:A2)\"")
    const csv = serializeCustomerProfilesToCsv([
      {
        id: "cus_1",
        email: "buyer@dilee.example.com",
        account_type: "enterprise",
        company_name: "@MaliciousFormulaCorp",
        sales_domain: "umbrellas",
        purchase_purpose: "enterprise_procurement",
        country_code: "us",
        tags: ["enterprise_buyer", "domain:umbrellas"],
        privacy_consent_at: "2026-12-12T00:00:00.000Z",
      },
    ])
    expect(csv).toContain("\"'@MaliciousFormulaCorp\"")
    expect(csv.includes("\r")).toBe(false)
  })

  it("isolates ordinary vs enterprise recommendations with private no-store headers and filters/exports customer personas", async () => {
    let activePolicy = { ...DEFAULT_MEMBER_PROFILE_POLICY }
    const customers = new Map<string, any>([
      [
        "cus_ent",
        {
          id: "cus_ent",
          email: "sourcing@acme.example.com",
          first_name: "Lin",
          last_name: "Chen",
          phone: "+1-415-555-0100",
          metadata: null,
        },
      ],
      [
        "cus_ind",
        {
          id: "cus_ind",
          email: "retail@home.example.com",
          first_name: "Sam",
          last_name: "Lee",
          phone: null,
          metadata: {
            account_type: "individual",
            purchase_purpose: "personal_retail",
            privacy_consent_accepted: true,
            privacy_consent_at: "2026-12-12T00:00:00Z",
            customer_tags: ["individual_buyer", "purpose:personal_retail"],
          },
        },
      ],
    ])
    const rules: any[] = []
    let ruleSeq = 0

    const scope = {
      resolve(token: string) {
        if (token === MEMBER_MARKETING_MODULE) {
          return {
            getEffectiveProfilePolicy: async () => ({ ...activePolicy }),
            saveEffectiveProfilePolicy: async (next: typeof activePolicy) => {
              activePolicy = { ...next }
              return { ...activePolicy }
            },
            createTagRecommendationRules: async (data: any) => {
              const item = { id: `trec_01J${++ruleSeq}`, ...data }
              rules.push(item)
              return item
            },
            listTagRecommendationRules: async (filter: { is_active?: boolean }) =>
              rules
                .filter((r) => filter.is_active === undefined || r.is_active === filter.is_active)
                .sort((a, b) => b.priority - a.priority),
          }
        }
        if (token === ContainerRegistrationKeys.QUERY) {
          return {
            async graph({ entity, filters }: { entity: string; filters?: { id?: string } }) {
              if (entity === "customer") {
                const all = [...customers.values()]
                return { data: filters?.id ? all.filter((c) => c.id === filters.id) : all }
              }
              return { data: [] }
            },
          }
        }
        if (token === Modules.CUSTOMER) {
          return {
            async updateCustomers(id: string, patch: any) {
              customers.set(id, { ...customers.get(id), ...patch })
            },
          }
        }
        throw new Error(`Unexpected token ${token}`)
      },
    }

    const asCustomer = (actorId: string, reqObj: Record<string, any> = {}) => {
      const wrapped = {
        header: () => undefined,
        auth_context: { actor_type: "customer", actor_id: actorId, auth_identity_id: `auth_${actorId}` },
        scope,
        ...reqObj,
      }
      let err: unknown
      requireOwnCustomer(wrapped as never, {} as never, (e?: unknown) => {
        err = e
      })
      if (err) throw err
      return wrapped
    }

    const polUpdateRes = mockResponse()
    await postAdminMemberPolicy(
      { body: { require_sales_domain: true }, scope } as never,
      polUpdateRes as never
    )
    expect(polUpdateRes.getBody().policy.require_sales_domain).toBe(true)

    const polGetRes = mockResponse()
    await getAdminMemberPolicy({ scope } as never, polGetRes as never)
    expect(polGetRes.getBody().policy.require_sales_domain).toBe(true)

    await expect(
      postStoreCustomerProfile(
        asCustomer("cus_ent", {
          body: {
            account_type: "enterprise",
            company_name: "Acme Rainwear Ltd",
            purchase_purpose: "enterprise_procurement",
            privacy_consent_accepted: true,
          },
        }) as never,
        mockResponse() as never
      )
    ).rejects.toThrow(/sales_domain is required/)

    const saveEntRes = mockResponse()
    await postStoreCustomerProfile(
      asCustomer("cus_ent", {
        body: {
          account_type: "enterprise",
          company_name: "Acme Rainwear Ltd",
          sales_domain: "umbrellas",
          purchase_purpose: "enterprise_procurement",
          country_code: "us",
          privacy_consent_accepted: true,
        },
      }) as never,
      saveEntRes as never
    )
    expect(saveEntRes.getBody().profile.tags).toContain("enterprise_buyer")
    expect(saveEntRes.headers["cache-control"]).toBe("private, no-store")

    const readMeRes = mockResponse()
    await getStoreCustomerProfile(asCustomer("cus_ent") as never, readMeRes as never)
    expect(readMeRes.getBody().customer_id).toBe("cus_ent")

    await postAdminRecommendation(
      {
        body: {
          target_tag: "enterprise_buyer",
          title_en: "OEM Bulk Umbrellas",
          title_zh: "企业大宗定制晴雨伞",
          product_handles: ["storm-golf-umbrella", "solar-patio-umbrella"],
          show_custom_inquiry_cta: true,
          priority: 10,
        },
        scope,
      } as never,
      mockResponse() as never
    )

    const entRecRes = mockResponse()
    await getStoreRecommendations(
      {
        auth_context: { actor_type: "customer", actor_id: "cus_ent" },
        scope,
      } as never,
      entRecRes as never
    )
    expect(entRecRes.headers["cache-control"]).toBe("private, no-store")
    expect(entRecRes.getBody()).toMatchObject({
      segment: "enterprise",
      show_custom_inquiry_cta: true,
      product_handles: ["storm-golf-umbrella", "solar-patio-umbrella"],
    })

    const indRecRes = mockResponse()
    await getStoreRecommendations(
      {
        auth_context: { actor_type: "customer", actor_id: "cus_ind" },
        scope,
      } as never,
      indRecRes as never
    )
    expect(indRecRes.getBody()).toMatchObject({
      segment: "individual",
      show_custom_inquiry_cta: false,
      product_handles: [],
    })

    const filterAdminRes = mockResponse()
    await getAdminCustomerProfiles(
      { query: { tag: "enterprise_buyer" }, scope } as never,
      filterAdminRes as never
    )
    expect(filterAdminRes.getBody().count).toBe(1)
    expect(filterAdminRes.getBody().customers[0].id).toBe("cus_ent")

    const exportRes = mockResponse()
    await exportAdminCustomerCsv(
      { query: { tag: "enterprise_buyer" }, scope } as never,
      exportRes as never
    )
    expect(exportRes.headers["content-type"]).toContain("text/csv")
    expect(String(exportRes.getBody())).toContain("Acme Rainwear Ltd")
  })

  it("enforces 20-way concurrent coupon redemption limits, new-customer 0-order rule, and exact pro-rata refund cent conservation", async () => {
    const allocations = allocateCouponDiscountAcrossLines(
      [
        { line_item_id: "line_1", quantity: 1, unit_price_minor: 3333 },
        { line_item_id: "line_2", quantity: 1, unit_price_minor: 3333 },
        { line_item_id: "line_3", quantity: 1, unit_price_minor: 3334 },
      ],
      1000
    )
    const sumDiscount = allocations.reduce((s, l) => s + l.discount_share_minor, 0)
    const sumNetPaid = allocations.reduce((s, l) => s + l.net_paid_line_minor, 0)
    expect(sumDiscount).toBe(1000)
    expect(sumNetPaid).toBe(9000)

    expect(
      "error" in
        validateCouponCreatePayload({
          code: "BAD_THRESH",
          kind: "threshold_fixed",
          currency_code: "usd",
          min_subtotal_minor: 1000,
          value_minor: 2000,
        })
    ).toBe(true)

    const coupons = new Map<string, any>()
    const redemptions: any[] = []
    const ordersByCustomer = new Map<string, any[]>([
      ["cus_veteran", [{ id: "order_old", status: "completed", canceled_at: null }]],
    ])
    let cpnSeq = 0
    let redSeq = 0

    const scope = {
      resolve(token: string) {
        if (token === MEMBER_MARKETING_MODULE) {
          return {
            createCouponRules: async (data: any) => {
              const row = { id: `cpn_01J${++cpnSeq}`, ...data }
              coupons.set(row.id, row)
              return row
            },
            listCouponRules: async (filter: { code?: string; id?: string }) =>
              [...coupons.values()].filter(
                (c) =>
                  (filter.code === undefined || c.code === filter.code) &&
                  (filter.id === undefined || c.id === filter.id)
              ),
            updateCouponRules: async (patch: any) => {
              const next = { ...coupons.get(patch.id), ...patch }
              coupons.set(patch.id, next)
              return next
            },
            listCouponRedemptions: async (filter: {
              coupon_id?: string
              customer_id?: string
              business_key?: string
            }) =>
              redemptions.filter(
                (r) =>
                  (filter.coupon_id === undefined || r.coupon_id === filter.coupon_id) &&
                  (filter.customer_id === undefined || r.customer_id === filter.customer_id) &&
                  (filter.business_key === undefined || r.business_key === filter.business_key)
              ),
            createCouponRedemptions: async (data: any) => {
              const row = { id: `cprd_01J${++redSeq}`, ...data }
              redemptions.push(row)
              return row
            },
          }
        }
        if (token === ContainerRegistrationKeys.QUERY) {
          return {
            async graph({ filters }: { filters?: { customer_id?: string } }) {
              return { data: ordersByCustomer.get(filters?.customer_id ?? "") ?? [] }
            },
          }
        }
        throw new Error(`Unexpected token ${token}`)
      },
    }

    await postAdminCoupon(
      {
        body: {
          code: "FLASH5",
          kind: "threshold_fixed",
          currency_code: "usd",
          min_subtotal_minor: 5000,
          value_minor: 1000,
          total_limit: 5,
        },
        scope,
      } as never,
      mockResponse() as never
    )

    await postAdminCoupon(
      {
        body: {
          code: "NEWBIE15",
          kind: "new_customer",
          currency_code: "usd",
          min_subtotal_minor: 3000,
          value_minor: 1500,
          total_limit: 50,
        },
        scope,
      } as never,
      mockResponse() as never
    )

    const makeRedeemReq = (customerId: string, code: string, idx: number) => {
      const hex = idx.toString(16).padStart(12, "0")
      const wrapped = {
        header: () => undefined,
        auth_context: { actor_type: "customer", actor_id: customerId, auth_identity_id: `a_${customerId}` },
        body: {
          code,
          business_key: `aaaaaaaa-aaaa-4aaa-8aaa-${hex}`,
          currency_code: "usd",
          lines: [{ line_item_id: "line_a", quantity: 1, unit_price_minor: 6000 }],
        },
        scope,
      }
      requireOwnCustomer(wrapped as never, {} as never, () => undefined)
      return wrapped
    }

    const raceOutcomes = await Promise.allSettled(
      Array.from({ length: 20 }, (_, idx) =>
        postStoreCouponRedeem(
          makeRedeemReq(`cus_racer_${idx}`, "FLASH5", idx) as never,
          mockResponse() as never
        )
      )
    )
    const winners = raceOutcomes.filter((o) => o.status === "fulfilled")
    const losers = raceOutcomes.filter((o) => o.status === "rejected")
    expect(winners).toHaveLength(5)
    expect(losers).toHaveLength(15)
    expect([...coupons.values()][0].redeemed_count).toBe(5)

    await expect(
      postStoreCouponRedeem(
        makeRedeemReq("cus_veteran", "NEWBIE15", 99) as never,
        mockResponse() as never
      )
    ).rejects.toThrow(/first order/)

    const freshRes = mockResponse()
    await postStoreCouponRedeem(
      makeRedeemReq("cus_fresh_1", "NEWBIE15", 100) as never,
      freshRes as never
    )
    expect(freshRes.getStatus()).toBe(201)
    expect(freshRes.getBody().evaluation.net_payable_minor).toBe(4500)

    await expect(
      postStoreCouponRedeem(
        makeRedeemReq("cus_fresh_1", "NEWBIE15", 101) as never,
        mockResponse() as never
      )
    ).rejects.toThrow(/already used this coupon/)

    const pctEval = evaluateCouponApplication({
      coupon: {
        id: "cpn_pct",
        code: "VIP10",
        kind: "percentage",
        currency_code: null,
        min_subtotal_minor: 0,
        value_minor: 0,
        percentage_bps: 1000,
        max_discount_minor: 500,
        total_limit: 10,
        redeemed_count: 0,
        starts_at: null,
        ends_at: null,
        is_active: true,
      },
      currency_code: "eur",
      lines: [{ line_item_id: "l1", quantity: 1, unit_price_minor: 8000 }],
    })
    expect(pctEval.applicable).toBe(true)
    if (pctEval.applicable) {
      expect(pctEval.discount_minor).toBe(500)
      expect(pctEval.net_payable_minor).toBe(7500)
    }
  })
})
