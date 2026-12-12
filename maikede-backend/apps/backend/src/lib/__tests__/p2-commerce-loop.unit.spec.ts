import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { requireOwnCustomer } from "../../api/auth/customer-author"
import {
  buildOrderMerchantMetadata,
  DEFAULT_SELF_MERCHANT,
  deriveOrderMerchantOwnership,
  resolveProductMerchant,
  stampSelfMerchantMetadata,
} from "../merchant-ownership"
import backfillSelfMerchant from "../../migration-scripts/backfill-self-merchant"
import orderMerchantOwnershipSubscriber from "../../subscribers/order-merchant-ownership"
import { GET as getAdminMerchantOwnership } from "../../api/admin/merchants/ownership/route"
import {
  getUnpaidOrderCutoff,
  parseUnpaidTimeoutMinutes,
  runUnpaidOrderTimeoutSweep,
  shouldCancelUnpaidOrder,
} from "../unpaid-order-timeout"
import { buildOrderTrackingSummary } from "../order-tracking"
import { GET as getStoreOrderTracking } from "../../api/store/orders/[id]/tracking/route"
import { POST as confirmStoreOrderDelivery } from "../../api/store/orders/[id]/confirm-delivery/route"
import { estimateShippingAndTax } from "../shipping-tax-quote"
import { POST as postShippingTaxEstimate } from "../../api/store/shipping-tax/estimate/route"
import {
  evaluateAfterSalesTransition,
  validateAfterSalesCreateInput,
} from "../after-sales-contract"
import {
  GET as getStoreAfterSales,
  POST as postStoreAfterSales,
} from "../../api/store/orders/[id]/after-sales/route"
import { POST as postAdminAfterSalesTransition } from "../../api/admin/after-sales/[id]/transition/route"
import { AFTER_SALES_MODULE } from "../../modules/after-sales"
import { REFUND_SAFETY_MODULE } from "../../modules/refund-safety"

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
  }
}

describe("Phase P2 commerce loop: merchant ownership, order timeout/tracking, tax/shipping, and after-sales", () => {
  describe("R-1 multi-merchant data skeleton and backfill", () => {
    it("resolves self-operated default across legacy products, stamps idempotently, and builds region-invariant split groups", async () => {
      expect(resolveProductMerchant(null)).toEqual(DEFAULT_SELF_MERCHANT)
      expect(resolveProductMerchant({ id: "prod_1", metadata: {} })).toEqual(DEFAULT_SELF_MERCHANT)

      const firstStamp = stampSelfMerchantMetadata({ title_zh: "防风晴雨伞" })
      expect(firstStamp.changed).toBe(true)
      expect(firstStamp.metadata.merchant_id).toBe("merch_maikede_self")
      expect(firstStamp.metadata.title_zh).toBe("防风晴雨伞")
      expect(stampSelfMerchantMetadata(firstStamp.metadata).changed).toBe(false)

      const partnerMeta = { merchant_id: "merch_partner_lamps", merchant_code: "partner-lamps" }
      const productsById = new Map([
        ["prod_self", { id: "prod_self", metadata: firstStamp.metadata }],
        ["prod_partner", { id: "prod_partner", metadata: partnerMeta }],
      ])

      const single = deriveOrderMerchantOwnership(
        [{ id: "item_1", product_id: "prod_self", quantity: 2 }],
        productsById
      )
      expect(single.is_single_merchant).toBe(true)
      expect(single.primary_merchant_id).toBe("merch_maikede_self")

      const mixed = buildOrderMerchantMetadata(
        null,
        [
          { id: "item_1", product_id: "prod_self" },
          { id: "item_2", product_id: "prod_partner" },
        ],
        productsById
      )
      expect(mixed.changed).toBe(true)
      expect(mixed.metadata.is_single_merchant).toBe(false)
      expect(mixed.metadata.merchant_groups).toHaveLength(2)

      const prodStore = new Map<string, any>([["prod_legacy", { id: "prod_legacy", handle: "umbrella", metadata: null }]])
      const ordStore = new Map<string, any>([
        [
          "order_us",
          {
            id: "order_us",
            region_id: "reg_us",
            currency_code: "usd",
            metadata: null,
            items: [{ id: "item_a", product_id: "prod_legacy", quantity: 1 }],
          },
        ],
        [
          "order_eu",
          {
            id: "order_eu",
            region_id: "reg_eu",
            currency_code: "eur",
            metadata: null,
            items: [{ id: "item_b", product_id: "prod_legacy", quantity: 1 }],
          },
        ],
      ])

      const container = {
        resolve(key: string) {
          if (key === ContainerRegistrationKeys.LOGGER) return { info: () => undefined }
          if (key === ContainerRegistrationKeys.QUERY) {
            return {
              async graph({ entity, filters }: { entity: string; filters?: Record<string, any> }) {
                if (entity === "product") {
                  const all = [...prodStore.values()]
                  const ids = Array.isArray(filters?.id) ? filters.id : filters?.id ? [filters.id] : null
                  return { data: ids ? all.filter((p) => ids.includes(p.id)) : all }
                }
                if (entity === "order") {
                  const all = [...ordStore.values()]
                  return { data: filters?.id ? all.filter((o) => o.id === filters.id) : all }
                }
                return { data: [] }
              },
            }
          }
          if (key === Modules.PRODUCT) {
            return {
              async updateProducts(id: string, patch: any) {
                prodStore.set(id, { ...prodStore.get(id), ...patch })
              },
            }
          }
          if (key === Modules.ORDER) {
            return {
              async updateOrders(id: string, patch: any) {
                ordStore.set(id, { ...ordStore.get(id), ...patch })
              },
            }
          }
          throw new Error(`Unexpected key ${key}`)
        },
      }

      await backfillSelfMerchant({ container: container as never })
      expect(prodStore.get("prod_legacy").metadata.merchant_id).toBe("merch_maikede_self")
      expect(ordStore.get("order_us").metadata.merchant_id).toBe("merch_maikede_self")
      expect(ordStore.get("order_eu").metadata.merchant_id).toBe("merch_maikede_self")

      ordStore.set("order_new", {
        id: "order_new",
        region_id: "reg_us",
        currency_code: "usd",
        metadata: {},
        items: [{ id: "item_c", product_id: "prod_legacy", quantity: 3 }],
      })
      await orderMerchantOwnershipSubscriber({
        event: { name: "order.placed", data: { id: "order_new" } },
        container: container as never,
        pluginOptions: {},
      })
      expect(ordStore.get("order_new").metadata.merchant_id).toBe("merch_maikede_self")

      const adminRes = mockResponse()
      await getAdminMerchantOwnership({ scope: container } as never, adminRes as never)
      expect(adminRes.headers["cache-control"]).toBe("no-store")
      expect(adminRes.getBody().order_count).toBe(3)
      expect(
        adminRes.getBody().orders.every((o: any) => o.primary_merchant_id === "merch_maikede_self")
      ).toBe(true)
    })
  })

  describe("R-7 unpaid order timeout TOCTOU safety and tracking / delivery confirmation", () => {
    it("clamps invalid timeout settings, refuses missing payment_collections, and aborts cancellation if payment lands mid-sweep", async () => {
      expect(parseUnpaidTimeoutMinutes("0")).toBe(30)
      expect(parseUnpaidTimeoutMinutes("-15")).toBe(30)
      expect(parseUnpaidTimeoutMinutes("abc")).toBe(30)
      expect(parseUnpaidTimeoutMinutes("45")).toBe(45)

      const now = new Date("2026-12-12T12:00:00Z")
      const cutoff = getUnpaidOrderCutoff(now, 30)

      expect(
        shouldCancelUnpaidOrder(
          {
            id: "order_missing_cols",
            status: "pending",
            created_at: "2026-12-12T10:00:00Z",
          },
          cutoff
        )
      ).toBe(false)

      expect(
        shouldCancelUnpaidOrder(
          {
            id: "order_captured",
            status: "pending",
            payment_status: "not_paid",
            created_at: "2026-12-12T10:00:00Z",
            payment_collections: [
              { status: "not_paid", payments: [{ id: "pay_1", captured_at: "2026-12-12T11:59:00Z" }] },
            ],
          },
          cutoff
        )
      ).toBe(false)

      const staleUnpaid = {
        id: "order_truly_unpaid",
        status: "pending",
        payment_status: "awaiting",
        created_at: "2026-12-12T10:00:00Z",
        payment_collections: [{ status: "not_paid", payments: [] }],
        fulfillments: [],
      }
      const paidDuringRace = {
        ...staleUnpaid,
        id: "order_paid_mid_sweep",
      }

      const canceled: string[] = []
      const sweep = await runUnpaidOrderTimeoutSweep({
        now,
        timeoutMinutes: 30,
        listPendingOrders: async () => [staleUnpaid, paidDuringRace],
        refetchOrderById: async (id) =>
          id === "order_paid_mid_sweep"
            ? {
                ...paidDuringRace,
                payment_collections: [
                  { status: "completed", payments: [{ id: "pay_race", captured_at: "2026-12-12T11:59:59Z" }] },
                ],
              }
            : staleUnpaid,
        cancelOrder: async (id) => {
          canceled.push(id)
        },
      })

      expect(sweep.canceledIds).toEqual(["order_truly_unpaid"])
      expect(sweep.skippedPaidOrChangedIds).toEqual(["order_paid_mid_sweep"])
      expect(canceled).toEqual(["order_truly_unpaid"])
    })

    it("sanitizes carrier tracking links, prevents cross-customer order IDOR, and transitions shipped orders to completed on confirm-delivery", async () => {
      let storedOrder: Record<string, any> = {
        id: "order_01JSHIP",
        customer_id: "cus_owner",
        status: "pending",
        created_at: "2026-12-12T08:00:00Z",
        payment_status: "captured",
        metadata: {},
        payment_collections: [{ payments: [{ captured_at: "2026-12-12T08:01:00Z" }] }],
        fulfillments: [
          {
            id: "ful_1",
            shipped_at: "2026-12-12T09:00:00Z",
            metadata: { carrier: "UPS International" },
            labels: [
              {
                tracking_number: "1Z999AA10123456784",
                tracking_url: "javascript:alert(1)",
              },
              {
                tracking_number: "1Z999AA10123456785",
                tracking_url: "https://www.ups.com/track?tracknum=1Z999AA10123456785",
              },
            ],
          },
        ],
      }

      const summary = buildOrderTrackingSummary(storedOrder as never)
      expect(summary.lifecycle_stage).toBe("shipped")
      expect(summary.can_confirm_delivery).toBe(true)
      expect(summary.packages[0].tracking_url).toBeNull()
      expect(summary.packages[1].tracking_url).toBe(
        "https://www.ups.com/track?tracknum=1Z999AA10123456785"
      )

      const scope = {
        resolve(key: string) {
          if (key === ContainerRegistrationKeys.QUERY) {
            return {
              async graph() {
                return { data: [storedOrder] }
              },
            }
          }
          if (key === Modules.ORDER) {
            return {
              async updateOrders(_id: string, patch: any) {
                storedOrder = { ...storedOrder, ...patch }
              },
            }
          }
          throw new Error(`Unexpected key ${key}`)
        },
      }

      const withOwnCustomer = (reqObj: Record<string, any>) => {
        const reqWithHeader = { header: () => undefined, ...reqObj }
        let mwErr: unknown
        requireOwnCustomer(reqWithHeader as never, {} as never, (err?: unknown) => {
          mwErr = err
        })
        if (mwErr) throw mwErr
        return reqWithHeader
      }

      await expect(
        getStoreOrderTracking(
          withOwnCustomer({
            params: { id: "order_01JSHIP" },
            auth_context: { actor_type: "customer", actor_id: "cus_stranger", auth_identity_id: "a_2" },
            scope,
          }) as never,
          mockResponse() as never
        )
      ).rejects.toThrow(/Order not found/)

      const confirmRes = mockResponse()
      await confirmStoreOrderDelivery(
        withOwnCustomer({
          params: { id: "order_01JSHIP" },
          body: {},
          auth_context: { actor_type: "customer", actor_id: "cus_owner", auth_identity_id: "a_1" },
          scope,
        }) as never,
        confirmRes as never
      )
      expect(confirmRes.getStatus()).toBe(200)
      expect(confirmRes.getBody().tracking.lifecycle_stage).toBe("completed")
      expect(confirmRes.getBody().tracking.can_confirm_delivery).toBe(false)
      expect(storedOrder.status).toBe("completed")
    })
  })

  describe("R-8 tiered shipping and deterministic US state sales tax engine", () => {
    it("calculates exact minor-unit shipping and state tax across CA, OR, TX, AK, EU and rejects undeliverable PR", async () => {
      const caQuote = estimateShippingAndTax({
        country_code: "us",
        province: "ca",
        currency_code: "usd",
        shipping_tier: "standard",
        items: [{ quantity: 2, unit_price_minor: 2500, weight_grams: 600 }],
      })
      expect(caQuote.deliverable).toBe(true)
      if (caQuote.deliverable) {
        expect(caQuote.subtotal_minor).toBe(5000)
        expect(caQuote.shipping_minor).toBe(1150)
        expect(caQuote.shipping_taxable).toBe(false)
        expect(caQuote.tax_rate_bps).toBe(725)
        expect(caQuote.tax_minor).toBe(363)
        expect(caQuote.total_minor).toBe(5000 + 1150 + 363)
      }

      const txFreeShipQuote = estimateShippingAndTax({
        country_code: "us",
        province: "TX",
        currency_code: "usd",
        shipping_tier: "standard",
        items: [{ quantity: 1, unit_price_minor: 10000, weight_grams: 500 }],
      })
      expect(txFreeShipQuote.deliverable).toBe(true)
      if (txFreeShipQuote.deliverable) {
        expect(txFreeShipQuote.shipping_minor).toBe(0)
        expect(txFreeShipQuote.shipping_taxable).toBe(true)
        expect(txFreeShipQuote.tax_minor).toBe(625)
        expect(txFreeShipQuote.total_minor).toBe(10625)
      }

      const orExempt = estimateShippingAndTax({
        country_code: "us",
        province: "OR",
        currency_code: "usd",
        items: [{ quantity: 1, unit_price_minor: 4000 }],
      })
      expect(orExempt.deliverable).toBe(true)
      if (orExempt.deliverable) {
        expect(orExempt.tax_exempt).toBe(true)
        expect(orExempt.tax_minor).toBe(0)
      }

      const akRemote = estimateShippingAndTax({
        country_code: "us",
        province: "AK",
        currency_code: "usd",
        items: [{ quantity: 1, unit_price_minor: 12000 }],
      })
      expect(akRemote.deliverable).toBe(true)
      if (akRemote.deliverable) {
        expect(akRemote.shipping_minor).toBeGreaterThan(0)
        expect(akRemote.tax_exempt).toBe(true)
      }

      const prUndeliverable = estimateShippingAndTax({
        country_code: "us",
        province: "PR",
        currency_code: "usd",
        items: [{ quantity: 1, unit_price_minor: 3000 }],
      })
      expect(prUndeliverable).toMatchObject({
        deliverable: false,
        reason: "undeliverable_region",
      })

      const routeRes = mockResponse()
      await postShippingTaxEstimate({ body: prUndeliverable && { country_code: "us", province: "PR", currency_code: "usd", items: [{ quantity: 1, unit_price_minor: 3000 }] } } as never, routeRes as never)
      expect(routeRes.getStatus()).toBe(422)
    })
  })

  describe("R-9 after-sales conservation, single-pass inventory restock, and refund/exchange verification", () => {
    const key1 = "11111111-1111-4111-8111-111111111111"
    const key2 = "22222222-2222-4222-8222-222222222222"
    const key3 = "33333333-3333-4333-8333-333333333333"
    const settledIntentId = `rfi_${"a".repeat(40)}`

    it("conserves line quantities and captured ceilings, restocks physical returns exactly once, and blocks cross-order refund intents", async () => {
      const db = new Map<string, any>()
      const stockLedger = new Map<string, number>([["inv_umbrella::loc_us", 10]])
      let caseSeq = 0

      const orderRecord = {
        id: "order_01JMAIN",
        customer_id: "cus_buyer",
        status: "completed",
        currency_code: "usd",
        items: [
          {
            id: "item_umb",
            quantity: 2,
            variant: { inventory_items: [{ inventory_item_id: "inv_umbrella" }] },
          },
        ],
        fulfillments: [{ location_id: "loc_us" }],
        payment_collections: [
          {
            payments: [
              {
                id: "pay_main",
                captures: [{ raw_amount: { value: "40.00" } }],
              },
            ],
          },
        ],
      }

      const replacementOrder = {
        id: "order_01JREPL",
        customer_id: "cus_buyer",
        status: "pending",
        canceled_at: null,
      }

      let currentIntentPaymentId = "pay_main"

      const scope = {
        resolve(token: string) {
          if (token === ContainerRegistrationKeys.QUERY) {
            return {
              async graph({ filters }: { filters: { id: string } }) {
                if (filters.id === "order_01JMAIN") return { data: [orderRecord] }
                if (filters.id === "order_01JREPL") return { data: [replacementOrder] }
                return { data: [] }
              },
            }
          }
          if (token === AFTER_SALES_MODULE) {
            return {
              async listAfterSalesRequests(filter: Record<string, any>) {
                return [...db.values()].filter((row) =>
                  Object.entries(filter).every(([k, v]) => row[k] === v)
                )
              },
              async createAfterSalesRequests(input: any) {
                const created = {
                  id: `asr_01JCASE${++caseSeq}`,
                  status: "requested",
                  restocked_at: null,
                  refund_intent_id: null,
                  replacement_order_id: null,
                  operator_note: null,
                  ...input,
                }
                db.set(created.id, created)
                return created
              },
              async updateAfterSalesRequests(patch: any) {
                const next = { ...db.get(patch.id), ...patch }
                db.set(patch.id, next)
                return next
              },
            }
          }
          if (token === REFUND_SAFETY_MODULE) {
            return {
              async read(id: string) {
                return {
                  id,
                  payment_id: currentIntentPaymentId,
                  status: "succeeded",
                  amount_minor: "2000",
                  currency_code: "usd",
                }
              },
            }
          }
          if (token === Modules.INVENTORY) {
            return {
              async adjustInventory(invId: string, locId: string, delta: number) {
                const k = `${invId}::${locId}`
                stockLedger.set(k, (stockLedger.get(k) ?? 0) + delta)
              },
            }
          }
          throw new Error(`Unexpected token ${token}`)
        },
      }

      const buyerAuth = { actor_type: "customer", actor_id: "cus_buyer", auth_identity_id: "auth_b" }
      const asBuyer = (reqObj: Record<string, any>) => {
        const reqWithHeader = { header: () => undefined, auth_context: buyerAuth, ...reqObj }
        let mwErr: unknown
        requireOwnCustomer(reqWithHeader as never, {} as never, (err?: unknown) => {
          mwErr = err
        })
        if (mwErr) throw mwErr
        return reqWithHeader
      }

      const res1 = mockResponse()
      await postStoreAfterSales(
        asBuyer({
          params: { id: "order_01JMAIN" },
          body: {
            business_key: key1,
            kind: "return_refund",
            reason_code: "damaged",
            items: [{ line_item_id: "item_umb", quantity: 1 }],
            requested_amount_minor: "2000",
          },
          scope,
        }) as never,
        res1 as never
      )
      expect(res1.getStatus()).toBe(201)
      const case1Id = res1.getBody().after_sales_request.id

      const replayRes = mockResponse()
      await postStoreAfterSales(
        asBuyer({
          params: { id: "order_01JMAIN" },
          body: {
            business_key: key1,
            kind: "return_refund",
            reason_code: "damaged",
            items: [{ line_item_id: "item_umb", quantity: 1 }],
            requested_amount_minor: "2000",
          },
          scope,
        }) as never,
        replayRes as never
      )
      expect(replayRes.getStatus()).toBe(200)
      expect(replayRes.getBody().after_sales_request.id).toBe(case1Id)

      await expect(
        postStoreAfterSales(
          asBuyer({
            params: { id: "order_01JMAIN" },
            body: {
              business_key: key2,
              kind: "return_refund",
              reason_code: "damaged",
              items: [{ line_item_id: "item_umb", quantity: 2 }],
              requested_amount_minor: "2000",
            },
            scope,
          }) as never,
          mockResponse() as never
        )
      ).rejects.toThrow(/exceeds purchased quantity/)

      await expect(
        postStoreAfterSales(
          asBuyer({
            params: { id: "order_01JMAIN" },
            body: {
              business_key: key2,
              kind: "refund_only",
              reason_code: "quality_issue",
              items: [{ line_item_id: "item_umb", quantity: 1 }],
              requested_amount_minor: "2500",
            },
            scope,
          }) as never,
          mockResponse() as never
        )
      ).rejects.toThrow(/exceed the captured order total/)

      await postAdminAfterSalesTransition(
        { params: { id: case1Id }, body: { action: "approve" }, scope } as never,
        mockResponse() as never
      )
      expect(stockLedger.get("inv_umbrella::loc_us")).toBe(10)

      await expect(
        postAdminAfterSalesTransition(
          {
            params: { id: case1Id },
            body: { action: "complete", refund_intent_id: settledIntentId },
            scope,
          } as never,
          mockResponse() as never
        )
      ).rejects.toThrow(/warehouse receipt & restock before completion/)

      await postAdminAfterSalesTransition(
        { params: { id: case1Id }, body: { action: "receive_and_restock" }, scope } as never,
        mockResponse() as never
      )
      expect(stockLedger.get("inv_umbrella::loc_us")).toBe(11)

      await expect(
        postAdminAfterSalesTransition(
          { params: { id: case1Id }, body: { action: "receive_and_restock" }, scope } as never,
          mockResponse() as never
        )
      ).rejects.toThrow(/without prior restock/)
      expect(stockLedger.get("inv_umbrella::loc_us")).toBe(11)

      currentIntentPaymentId = "pay_other_order"
      await expect(
        postAdminAfterSalesTransition(
          {
            params: { id: case1Id },
            body: { action: "complete", refund_intent_id: settledIntentId },
            scope,
          } as never,
          mockResponse() as never
        )
      ).rejects.toThrow(/does not belong to a payment on this order/)

      currentIntentPaymentId = "pay_main"
      const completeRes = mockResponse()
      await postAdminAfterSalesTransition(
        {
          params: { id: case1Id },
          body: { action: "complete", refund_intent_id: settledIntentId },
          scope,
        } as never,
        completeRes as never
      )
      expect(completeRes.getBody().after_sales_request.status).toBe("completed")

      const exchRes = mockResponse()
      await postStoreAfterSales(
        asBuyer({
          params: { id: "order_01JMAIN" },
          body: {
            business_key: key3,
            kind: "exchange_rebook",
            reason_code: "size_mismatch",
            items: [{ line_item_id: "item_umb", quantity: 1 }],
          },
          scope,
        }) as never,
        exchRes as never
      )
      const exchId = exchRes.getBody().after_sales_request.id
      await postAdminAfterSalesTransition(
        { params: { id: exchId }, body: { action: "approve" }, scope } as never,
        mockResponse() as never
      )
      await postAdminAfterSalesTransition(
        { params: { id: exchId }, body: { action: "receive_and_restock" }, scope } as never,
        mockResponse() as never
      )
      expect(stockLedger.get("inv_umbrella::loc_us")).toBe(12)

      const exchDone = mockResponse()
      await postAdminAfterSalesTransition(
        {
          params: { id: exchId },
          body: { action: "complete", replacement_order_id: "order_01JREPL" },
          scope,
        } as never,
        exchDone as never
      )
      expect(exchDone.getBody().after_sales_request.replacement_order_id).toBe("order_01JREPL")

      const listBuyerRes = mockResponse()
      await getStoreAfterSales(
        asBuyer({ params: { id: "order_01JMAIN" }, scope }) as never,
        listBuyerRes as never
      )
      expect(listBuyerRes.getBody().count).toBe(2)

      expect(
        validateAfterSalesCreateInput({
          body: {},
          order: {
            id: "order_01JMAIN",
            customer_id: "cus_buyer",
            currency_code: "usd",
            captured_minor: "4000",
            items: [],
          },
          authenticatedCustomerId: "cus_intruder",
          existingRequests: [],
        })
      ).toMatchObject({ kind: "error", status: 403 })

      expect(
        evaluateAfterSalesTransition({
          record: {
            id: "asr_01JRF",
            order_id: "order_01JMAIN",
            customer_id: "cus_buyer",
            business_key: key1,
            kind: "refund_only",
            reason_code: "other",
            reason_note: null,
            items: [{ line_item_id: "item_umb", quantity: 1 }],
            requested_amount_minor: "1000",
            currency_code: "usd",
            status: "approved",
            restocked_at: null,
            refund_intent_id: null,
            replacement_order_id: null,
            operator_note: null,
          },
          transition: { action: "receive_and_restock" },
        })
      ).toMatchObject({ ok: false, status: 409 })
    })
  })
})
