import { MedusaError, Modules } from "@medusajs/framework/utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { GET as getMerchantOverview } from "../../api/admin/merchant-workspace/overview/route"
import { POST as submitProductAudit } from "../../api/admin/merchant-workspace/products/[id]/submit-audit/route"
import { GET as getOperatorCapabilities } from "../../api/admin/operator-session/capabilities/route"
import { POST as decidePlatformProductAudit } from "../../api/admin/platform/product-audits/[id]/route"
import { GET as listPlatformProductAudits } from "../../api/admin/platform/product-audits/route"
import { GET as getSalesReportRoute } from "../../api/admin/reports/sales/route"
import { guardPlatformProductAuditMetadata } from "../../api/middlewares"
import {
  findForbiddenProductPayloadReason,
  readPlatformGovernance,
  readSalesReports,
  resolveOperatorCapabilities,
} from "../operator-roles"
import {
  compileSalesReport,
  parseSalesReportQuery,
} from "../sales-report"
import { AFTER_SALES_MODULE } from "../../modules/after-sales"
import { INQUIRY_MODULE } from "../../modules/inquiry"
import { REFUND_SAFETY_MODULE } from "../../modules/refund-safety"
import { REVIEW_MODULE } from "../../modules/review"

function mockRes() {
  const headers = new Map<string, string>()
  let statusCode = 200
  let body: any = undefined
  return {
    headers,
    get statusCode() {
      return statusCode
    },
    get body() {
      return body
    },
    setHeader(key: string, val: string) {
      headers.set(key.toLowerCase(), val)
    },
    status(code: number) {
      statusCode = code
      return this
    },
    json(payload: unknown) {
      body = payload
      return this
    },
  }
}

function runMiddleware(mw: any, req: any, res: any = mockRes()): Promise<unknown> {
  return new Promise((resolve) => {
    Promise.resolve(mw(req, res, (err?: unknown) => resolve(err ?? null))).catch(resolve)
  })
}

describe("Phase P4: Exact Multi-Currency Sales Report & Dual-Role Governance", () => {
  const savedEnv = { ...process.env }

  beforeEach(() => {
    for (const key of [
      "MERCHANT_OPERATOR_READ_IDS",
      "MERCHANT_OPERATOR_WRITE_IDS",
      "INQUIRY_OPERATOR_READ_IDS",
      "INQUIRY_OPERATOR_WRITE_IDS",
      "SALES_REPORT_READ_IDS",
      "PLATFORM_ADMIN_READ_IDS",
      "PLATFORM_ADMIN_WRITE_IDS",
      "SITE_OPS_OPERATOR_READ_IDS",
      "SITE_OPS_OPERATOR_WRITE_IDS",
      "MEMBER_OPERATOR_READ_IDS",
      "MEMBER_OPERATOR_WRITE_IDS",
      "MEMBER_OPERATOR_EXPORT_IDS",
    ]) {
      delete process.env[key]
    }
  })

  afterAll(() => {
    process.env = savedEnv
  })

  it("reconciles USD and EUR sample orders independently without float drift or refund double-counting", () => {
    const parsed = parseSalesReportQuery({
      from: "2026-12-01",
      to: "2026-12-10",
      granularity: "day",
      timezone: "America/New_York",
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const report = compileSalesReport({
      query: parsed.value,
      rawFrom: parsed.rawFrom,
      rawTo: parsed.rawTo,
      orders: [
        {
          id: "order_usd_1",
          status: "completed",
          created_at: "2026-12-02T03:30:00Z",
          currency_code: "usd",
          metadata: { merchant_id: "merch_maikede_self" },
          payment_collections: [
            {
              payments: [
                {
                  id: "pay_usd_1",
                  captures: [{ id: "cap_1", raw_amount: { value: "120.50" } }],
                  refunds: [{ id: "ref_mirror_1", status: "succeeded", raw_amount: { value: "20.50" } }],
                },
              ],
            },
          ],
        },
        {
          id: "order_usd_2",
          status: "completed",
          created_at: "2026-12-03T15:00:00Z",
          currency_code: "usd",
          metadata: { merchant_id: "merch_maikede_self" },
          payment_collections: [
            {
              payments: [
                {
                  id: "pay_usd_2",
                  captures: [{ id: "cap_2", amount: 79.49 }],
                  refunds: [],
                },
              ],
            },
          ],
        },
        {
          id: "order_usd_before_ny_window",
          status: "completed",
          created_at: "2026-12-01T02:00:00Z",
          currency_code: "usd",
          payment_collections: [
            {
              payments: [
                {
                  id: "pay_usd_early",
                  captures: [{ id: "cap_early", raw_amount: { value: "500.00" } }],
                },
              ],
            },
          ],
        },
        {
          id: "order_usd_canceled",
          status: "canceled",
          canceled_at: "2026-12-04T10:00:00Z",
          created_at: "2026-12-04T09:00:00Z",
          currency_code: "usd",
          payment_collections: [{ payments: [{ id: "pay_c", captures: [] }] }],
        },
        {
          id: "order_eur_1",
          status: "completed",
          created_at: "2026-12-05T12:00:00Z",
          currency_code: "eur",
          payment_collections: [
            {
              payments: [
                {
                  id: "pay_eur_1",
                  captures: [{ id: "cap_eur_1", raw_amount: { value: "88.00" } }],
                  refunds: [{ id: "ref_eur_1", status: "succeeded", raw_amount: { value: "22.00" } }],
                },
              ],
            },
          ],
        },
      ],
      refundIntents: [
        {
          id: "rfi_1111111111111111111111111111111111111111",
          payment_id: "pay_usd_1",
          currency_code: "usd",
          status: "succeeded",
          amount_minor: "2050",
        },
        {
          id: "rfi_2222222222222222222222222222222222222222",
          payment_id: "pay_usd_2",
          currency_code: "usd",
          status: "succeeded",
          amount_minor: "1000",
        },
      ],
      afterSales: [
        {
          id: "asr_1",
          order_id: "order_usd_1",
          currency_code: "usd",
          status: "completed",
          requested_amount_minor: "2050",
          refund_intent_id: "rfi_1111111111111111111111111111111111111111",
        },
      ],
    })

    expect(report.ledgers.usd.order_count).toBe(2)
    expect(report.ledgers.usd.canceled_order_count).toBe(1)
    expect(report.ledgers.usd.gross_captured_minor).toBe("19999")
    expect(report.ledgers.usd.refunded_minor).toBe("3050")
    expect(report.ledgers.usd.net_sales_minor).toBe("16949")
    expect(report.ledgers.usd.average_order_value_minor).toBe("10000")
    expect(report.ledgers.usd.refund_rate_bps).toBe(1525)
    expect(report.ledgers.usd.buckets.map((b) => b.bucket_key)).toEqual([
      "2026-12-01",
      "2026-12-03",
    ])

    expect(report.ledgers.eur.order_count).toBe(1)
    expect(report.ledgers.eur.gross_captured_minor).toBe("8800")
    expect(report.ledgers.eur.refunded_minor).toBe("2200")
    expect(report.ledgers.eur.net_sales_minor).toBe("6600")
    expect(report.ledgers.eur.refund_rate_bps).toBe(2500)
  })

  it("rejects non-leap-year dates, invalid timezones, reversed windows and mixed date/timestamp filters", () => {
    expect(parseSalesReportQuery({ from: "2025-02-29" }).ok).toBe(false)
    expect(parseSalesReportQuery({ timezone: "Mars/Olympus_Mons" }).ok).toBe(false)
    expect(parseSalesReportQuery({ from: "2026-12-10", to: "2026-12-01" }).ok).toBe(false)
    expect(
      parseSalesReportQuery({ from: "2026-12-01", to: "2026-12-10T00:00:00Z" }).ok
    ).toBe(false)
  })

  it("separates merchant operator capabilities from platform admin capabilities and enforces 403 on API boundaries", async () => {
    process.env.MERCHANT_OPERATOR_READ_IDS = "usr_merch_1"
    process.env.MERCHANT_OPERATOR_WRITE_IDS = "usr_merch_1"
    process.env.PLATFORM_ADMIN_READ_IDS = "usr_plat_1"
    process.env.PLATFORM_ADMIN_WRITE_IDS = "usr_plat_1"
    process.env.SITE_OPS_OPERATOR_READ_IDS = "usr_plat_1"
    process.env.MEMBER_OPERATOR_EXPORT_IDS = "usr_plat_1"

    const merchCaps = resolveOperatorCapabilities("usr_merch_1")
    expect(merchCaps.roles).toEqual(["merchant_operator"])
    expect(merchCaps.report_scope).toBe("merchant")
    expect(merchCaps.navigation.show_platform_governance).toBe(false)
    expect(merchCaps.navigation.show_site_ops).toBe(false)
    expect(merchCaps.surfaces.members_marketing.export).toBe(false)

    const platCaps = resolveOperatorCapabilities("usr_plat_1")
    expect(platCaps.roles).toEqual(["platform_admin"])
    expect(platCaps.report_scope).toBe("platform")
    expect(platCaps.navigation.show_platform_governance).toBe(true)

    const merchReq: any = {
      auth_context: {
        actor_type: "user",
        actor_id: "usr_merch_1",
        auth_identity_id: "auth_merch_1",
      },
    }
    const deniedErr = await runMiddleware(readPlatformGovernance, merchReq)
    expect(deniedErr).toBeInstanceOf(MedusaError)
    expect((deniedErr as MedusaError).type).toBe(MedusaError.Types.FORBIDDEN)

    const reportAllowedErr = await runMiddleware(readSalesReports, merchReq)
    expect(reportAllowedErr).toBeNull()

    const capRes = mockRes()
    await getOperatorCapabilities(merchReq, capRes as any)
    expect(capRes.body.capabilities.report_scope).toBe("merchant")
  })

  it("blocks merchant-scoped operators from querying another merchant's sales report while allowing platform scope", async () => {
    process.env.MERCHANT_OPERATOR_READ_IDS = "usr_merch_1"
    process.env.PLATFORM_ADMIN_READ_IDS = "usr_plat_1"

    const mockScope = {
      resolve(key: string) {
        if (key === ContainerRegistrationKeys.QUERY) {
          return {
            graph: async ({ entity }: { entity: string }) => {
              if (entity === "order") {
                return {
                  data: [
                    {
                      id: "order_self_1",
                      status: "completed",
                      created_at: "2026-12-05T10:00:00Z",
                      currency_code: "usd",
                      metadata: { merchant_id: "merch_maikede_self" },
                      payment_collections: [
                        {
                          payments: [
                            {
                              id: "pay_s1",
                              captures: [{ id: "c1", raw_amount: { value: "50.00" } }],
                            },
                          ],
                        },
                      ],
                    },
                    {
                      id: "order_other_1",
                      status: "completed",
                      created_at: "2026-12-05T11:00:00Z",
                      currency_code: "usd",
                      metadata: { merchant_id: "merch_partner_two" },
                      payment_collections: [
                        {
                          payments: [
                            {
                              id: "pay_o1",
                              captures: [{ id: "c2", raw_amount: { value: "90.00" } }],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                }
              }
              return { data: [] }
            },
          }
        }
        if (key === REFUND_SAFETY_MODULE) {
          return { listRefundIntents: async () => [] }
        }
        if (key === AFTER_SALES_MODULE) {
          return { listAfterSalesRequests: async () => [] }
        }
        throw new Error(`Unexpected key ${key}`)
      },
    }

    await expect(
      getSalesReportRoute(
        {
          auth_context: {
            actor_type: "user",
            actor_id: "usr_merch_1",
            auth_identity_id: "auth_m1",
          },
          query: { merchant_id: "merch_partner_two" },
          scope: mockScope,
        } as any,
        mockRes() as any
      )
    ).rejects.toThrow(/merch_maikede_self/)

    const merchRes = mockRes()
    await getSalesReportRoute(
      {
        auth_context: {
          actor_type: "user",
          actor_id: "usr_merch_1",
          auth_identity_id: "auth_m1",
        },
        query: {},
        scope: mockScope,
      } as any,
      merchRes as any
    )
    expect(merchRes.body.report_scope).toBe("merchant")
    expect(merchRes.body.report.ledgers.usd.gross_captured_minor).toBe("5000")

    const platRes = mockRes()
    await getSalesReportRoute(
      {
        auth_context: {
          actor_type: "user",
          actor_id: "usr_plat_1",
          auth_identity_id: "auth_p1",
        },
        query: {},
        scope: mockScope,
      } as any,
      platRes as any
    )
    expect(platRes.body.report_scope).toBe("platform")
    expect(platRes.body.report.ledgers.usd.gross_captured_minor).toBe("14000")
  })

  it("enforces merchant audit submission, certification gate, platform audit decisions and native product metadata guards", async () => {
    process.env.MERCHANT_OPERATOR_READ_IDS = "usr_merch_1"
    process.env.MERCHANT_OPERATOR_WRITE_IDS = "usr_merch_1"
    process.env.PLATFORM_ADMIN_READ_IDS = "usr_plat_1"
    process.env.PLATFORM_ADMIN_WRITE_IDS = "usr_plat_1"

    expect(
      findForbiddenProductPayloadReason(
        { metadata: { platform_audit_status: "approved" } },
        "usr_merch_1"
      )
    ).toMatch(/platform_audit_status/)

    expect(
      findForbiddenProductPayloadReason(
        { metadata: { merchant_id: "merch_other_spoof" } },
        "usr_merch_1"
      )
    ).toMatch(/merch_maikede_self/)

    let storedProduct: Record<string, any> = {
      id: "prod_umbrella_1",
      handle: "uv-umbrella",
      title: "UV Umbrella",
      status: "draft",
      categories: [{ id: "cat_outer" }],
      metadata: {
        certification_type: "OEKO-TEX",
        certification_number: "OT-2026-88",
      },
    }

    const mockScope = {
      resolve(key: string) {
        if (key === ContainerRegistrationKeys.QUERY) {
          return {
            graph: async ({ entity }: { entity: string }) => {
              if (entity === "product") return { data: [storedProduct] }
              if (entity === "product_category") {
                return {
                  data: [
                    {
                      id: "cat_outer",
                      name: "Umbrellas",
                      metadata: { required_certifications: ["OEKO-TEX"] },
                    },
                  ],
                }
              }
              if (entity === "inventory_item") {
                return {
                  data: [
                    {
                      id: "iitem_1",
                      sku: "UMB-UV-01",
                      title: "UV Umbrella Black",
                      location_levels: [
                        { location_id: "sloc_us", stocked_quantity: 8, reserved_quantity: 5 },
                      ],
                    },
                  ],
                }
              }
              if (entity === "order") return { data: [] }
              return { data: [] }
            },
          }
        }
        if (key === Modules.PRODUCT) {
          return {
            updateProducts: async (_id: string, patch: Record<string, any>) => {
              storedProduct = {
                ...storedProduct,
                ...(patch.status ? { status: patch.status } : {}),
                ...(patch.metadata ? { metadata: patch.metadata } : {}),
              }
              return storedProduct
            },
          }
        }
        if (key === INQUIRY_MODULE) {
          return { listAndCountInquiries: async () => [[], 2] }
        }
        if (key === REVIEW_MODULE) {
          return { listAndCountProductQuestions: async () => [[], 1] }
        }
        if (key === AFTER_SALES_MODULE) {
          return { listAndCountAfterSalesRequests: async () => [[{ id: "asr_1" }], 1] }
        }
        throw new Error(`Unexpected key ${key}`)
      },
    }

    const overviewRes = mockRes()
    await getMerchantOverview(
      { query: { low_stock_threshold: "5" }, scope: mockScope } as any,
      overviewRes as any
    )
    expect(overviewRes.body.low_stock_alerts).toHaveLength(1)
    expect(overviewRes.body.low_stock_alerts[0].available_quantity).toBe(3)
    expect(overviewRes.body.queues.pending_inquiries_count).toBe(2)

    const submitRes = mockRes()
    await submitProductAudit(
      {
        auth_context: {
          actor_type: "user",
          actor_id: "usr_merch_1",
          auth_identity_id: "auth_m1",
        },
        params: { id: "prod_umbrella_1" },
        scope: mockScope,
      } as any,
      submitRes as any
    )
    expect(submitRes.body.audit_status).toBe("pending")
    expect(storedProduct.metadata.platform_audit_status).toBe("pending")

    const bypassErr = await runMiddleware(guardPlatformProductAuditMetadata, {
      auth_context: {
        actor_type: "user",
        actor_id: "usr_merch_1",
        auth_identity_id: "auth_m1",
      },
      params: { id: "prod_umbrella_1" },
      body: { status: "published" },
      scope: mockScope,
    })
    expect(bypassErr).toBeInstanceOf(MedusaError)
    expect((bypassErr as MedusaError).type).toBe(MedusaError.Types.FORBIDDEN)

    const listRes = mockRes()
    await listPlatformProductAudits(
      { query: { audit_status: "pending" }, scope: mockScope } as any,
      listRes as any
    )
    expect(listRes.body.audits).toHaveLength(1)
    expect(listRes.body.audits[0].certification_ok).toBe(true)

    const approveRes = mockRes()
    await decidePlatformProductAudit(
      {
        auth_context: {
          actor_type: "user",
          actor_id: "usr_plat_1",
          auth_identity_id: "auth_p1",
        },
        params: { id: "prod_umbrella_1" },
        body: { action: "approve", note: "OEKO-TEX certificate verified", publish: true },
        scope: mockScope,
      } as any,
      approveRes as any
    )
    expect(approveRes.body.audit.audit_status).toBe("approved")
    expect(storedProduct.status).toBe("published")
  })
})
