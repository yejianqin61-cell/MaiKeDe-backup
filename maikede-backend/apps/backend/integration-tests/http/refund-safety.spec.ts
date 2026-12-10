import { randomUUID } from "node:crypto"
import { Modules } from "@medusajs/framework/utils"
import { refundPaymentWorkflow, setAuthAppMetadataWorkflow } from "@medusajs/medusa/core-flows"
import { refundTransportKey } from "../../src/workflows/execute-refund-intent"
import { refundLedger } from "../../src/workflows/refund-intent"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { capturedPayPalPayment, installPayPalRefundFixture } from "./paypal-refund-fixture"

if (process.env.MAIKEDE_TEST_ISOLATED !== "1" || !/^maikede_test_refund_[a-f0-9]{24}$/.test(process.env.MAIKEDE_TEST_DB_NAME ?? "")) {
  throw new Error("Run the refund HTTP suite through the isolated PostgreSQL harness.")
}

jest.setTimeout(120_000)
const gateway = installPayPalRefundFixture()

medusaIntegrationTestRunner({
  dbName: process.env.MAIKEDE_TEST_DB_NAME,
  testSuite: ({ api, getContainer }) => {
    describe("native refund protections", () => {
      let headers: { authorization: string }
      let operatorId: string
      const readSetting = "REFUND_OPERATOR_READ_IDS"
      const writeSetting = "REFUND_OPERATOR_WRITE_IDS"
      const initialRead = process.env[readSetting]
      const initialWrite = process.env[writeSetting]

      function setOperatorPermission(setting: string, value: string | undefined) {
        if (value === undefined) delete process.env[setting]
        else process.env[setting] = value
      }

      async function createOperator() {
        const container = getContainer()
        const email = `refund-${randomUUID()}@example.invalid`
        const password = randomUUID()
        const user = await container.resolve(Modules.USER).createUsers({ email })
        const registered = await container.resolve(Modules.AUTH).register("emailpass", { body: { email, password } })
        if (!registered.success || !registered.authIdentity) throw new Error("Failed to register isolated admin fixture.")
        await setAuthAppMetadataWorkflow(container).run({
          input: { authIdentityId: registered.authIdentity.id, actorType: "user", value: user.id },
        })
        const login = await api.post("/auth/user/emailpass", { email, password })
        expect(typeof login.data.token).toBe("string")
        return { id: user.id, headers: { authorization: `Bearer ${login.data.token}` } }
      }

      beforeAll(async () => {
        const operator = await createOperator()
        operatorId = operator.id
        headers = operator.headers
        setOperatorPermission(readSetting, operatorId)
        setOperatorPermission(writeSetting, operatorId)
      })

      afterAll(() => {
        setOperatorPermission(readSetting, initialRead)
        setOperatorPermission(writeSetting, initialWrite)
      })

      it("keeps native refund authentication in force", async () => {
        const response = await api.post("/admin/payments/pay_fixture/refund", { amount: 1 }, { validateStatus: () => true })
        expect(response.status).toBe(401)
      })

      it("rejects the authenticated native refund before payment lookup", async () => {
        const response = await api.post("/admin/payments/pay_fixture/refund", { amount: 1 }, { headers, validateStatus: () => true })
        expect(response.status).toBeGreaterThanOrEqual(400)
        expect(response.status).toBeLessThan(500)
        expect(response.data.message).toMatch(/managed refund process/i)
      })

      it.each(["run", "steps/success", "steps/failure"])("rejects authenticated generic workflow writes to %s", async (path) => {
        const body = path === "run" ? {} : { step_id: "fixture", transaction_id: "fixture" }
        const response = await api.post(`/admin/workflows-executions/refund-payment-workflow/${path}`, body, { headers, validateStatus: () => true })
        expect(response.status).toBeGreaterThanOrEqual(400)
        expect(response.status).toBeLessThan(500)
        expect(response.data.message).toMatch(/generic workflow mutations/i)
      })

      it("retains authenticated workflow reads", async () => {
        const response = await api.get("/admin/workflows-executions", { headers })
        expect(response.status).toBe(200)
      })

      it("requires a signed-in admin for managed refund intents", async () => {
        const response = await api.post("/admin/refund-intents", {
          payment_id: "pay_fixture", business_key: randomUUID(), amount: "1.00",
        }, { validateStatus: () => true })
        expect(response.status).toBe(401)
      })

      it("denies managed refund reads and writes to an authenticated user without configured permissions", async () => {
        const previousRead = process.env.REFUND_OPERATOR_READ_IDS
        const previousWrite = process.env.REFUND_OPERATOR_WRITE_IDS
        delete process.env.REFUND_OPERATOR_READ_IDS
        delete process.env.REFUND_OPERATOR_WRITE_IDS
        try {
          const list = await api.get("/admin/refund-intents", { headers, validateStatus: () => true })
          const prepare = await api.post("/admin/refund-intents", { forbidden_payload: true }, { headers, validateStatus: () => true })
          expect([list.status, prepare.status]).toEqual([403, 403])
        } finally {
          setOperatorPermission(readSetting, previousRead)
          setOperatorPermission(writeSetting, previousWrite)
        }
      })

      it("keeps read-only and write-only identities separate before ledger or gateway effects", async () => {
        const container = getContainer()
        const reader = await createOperator()
        const writer = await createOperator()
        const outsider = await createOperator()
        const payment = await capturedPayPalPayment(container)
        const base = "/admin/refund-intents"
        const createBody = { payment_id: payment.id, business_key: randomUUID(), amount: "5.00" }
        const previousRead = process.env[readSetting]
        const previousWrite = process.env[writeSetting]
        setOperatorPermission(readSetting, `${operatorId}, ${reader.id}, ${outsider.id}_extra`)
        setOperatorPermission(writeSetting, `${operatorId}, ${writer.id}`)
        const options = (requestHeaders: Record<string, string>) => ({ headers: requestHeaders, validateStatus: () => true })
        try {
          const created = await api.post(base, createBody, options(writer.headers))
          expect(created.status).toBe(200)
          const id: string = created.data.intent.id
          const path = `${base}/${id}`
          const before = { writes: gateway.refundWrites.length, reads: gateway.refundReads.length }
          expect((await api.get(base, options({}))).status).toBe(401)
          expect((await api.get(path, options(writer.headers))).status).toBe(403)
          expect((await api.get(path, options({ ...outsider.headers, "x-user-id": reader.id }))).status).toBe(403)
          expect((await api.get(path, options(reader.headers))).data.intent).toMatchObject({ id, status: "prepared" })
          const listed = await api.get(base, { ...options(reader.headers), params: { payment_id: payment.id } })
          expect(listed.data.intents.map((intent: { id: string }) => intent.id)).toEqual([id])
          const attempts = await Promise.all([
            api.post(base, { ...createBody, business_key: randomUUID() }, options(reader.headers)),
            api.post(`${path}/execute`, {}, options(reader.headers)),
            api.post(`${path}/cancel`, {}, options(reader.headers)),
            api.post(`${path}/reconcile`, { refund_id: "fixture-unapproved" }, options(reader.headers)),
          ])
          expect(attempts.map(({ status }) => status)).toEqual([403, 403, 403, 403])
          expect((await refundLedger(container).read(id)).status).toBe("prepared")
          expect((await refundLedger(container).listAndCountRefundIntents({ payment_id: payment.id }))[1]).toBe(1)
          expect({ writes: gateway.refundWrites.length, reads: gateway.refundReads.length }).toEqual(before)
          const executed = await api.post(`${path}/execute`, {}, options(headers))
          expect(executed.data.intent).toMatchObject({ id, status: "succeeded" })
          expect(gateway.refundWrites.filter(({ invoice }) => invoice === id)).toHaveLength(1)
        } finally {
          setOperatorPermission(readSetting, previousRead)
          setOperatorPermission(writeSetting, previousWrite)
        }
      })

      it("rejects a forged captured balance before payment lookup", async () => {
        const response = await api.post("/admin/refund-intents", {
          payment_id: "pay_fixture", business_key: randomUUID(), amount: "1.00", captured_amount: "99999.00",
        }, { headers, validateStatus: () => true })
        expect(response.status).toBe(400)
        expect(JSON.stringify(response.data)).toMatch(/captured_amount/)
      })

      it("executes a full verified refund once and replays the recorded result without a second write", async () => {
        const payment = await capturedPayPalPayment(getContainer())
        const response = await api.post("/admin/refund-intents", {
          payment_id: payment.id, business_key: randomUUID(), amount: "19.99",
        }, { headers, validateStatus: () => true })
        expect(response.status).toBe(200)
        expect(response.data.intent).toMatchObject({ status: "prepared", amount_minor: "1999", payment_id: payment.id })
        const id = response.data.intent.id
        const execute = () => api.post(`/admin/refund-intents/${id}/execute`, {}, { headers, validateStatus: () => true })
        const completed = await execute()
        expect(completed.status).toBe(200)
        expect(completed.data.intent).toMatchObject({ id, status: "succeeded" })
        const replay = await execute()
        expect(replay.status).toBe(200)
        expect(replay.data.intent).toEqual(completed.data.intent)
        expect(gateway.refundWrites.filter(({ invoice }) => invoice === id)).toHaveLength(1)
        expect(JSON.stringify(completed.data)).not.toMatch(/rf1\.|attempt_id|idempotency_key/)
        const native = await api.get(`/admin/payments/${payment.id}`, { headers, params: { fields: "id,refunds.id,refunds.idempotency_key" } })
        expect(JSON.stringify(native.data)).not.toMatch(/rf1\./)
        const cancellation = await api.post(`/admin/orders/${payment.linked_order_id}/cancel`, {}, { headers, validateStatus: () => true })
        expect(cancellation.status).toBe(200)
        expect(gateway.refundWrites.filter(({ invoice }) => invoice === id)).toHaveLength(1)
      })

      it("keeps a live claim read-only and recovers native success after an interrupted ledger update", async () => {
        const container = getContainer()
        const payment = await capturedPayPalPayment(container)
        const response = await api.post("/admin/refund-intents", {
          payment_id: payment.id, business_key: randomUUID(), amount: "5.00",
        }, { headers })
        const id = response.data.intent.id
        const ledger = refundLedger(container)
        const claim = await ledger.claim(id)
        expect(claim.claimed).toBe(true)
        const beforeReads = gateway.refundReads.length
        const path = `/admin/refund-intents/${id}/reconcile`
        const inFlight = await api.post(path, { refund_id: "fixture-not-yet-visible" }, { headers })
        expect(inFlight.data.intent).toMatchObject({ status: "dispatching" })
        expect(gateway.refundReads).toHaveLength(beforeReads)
        await refundPaymentWorkflow(container).run({ input: {
          payment_id: payment.id, amount: "5.00", idempotency_key: refundTransportKey(claim.intent),
        } })
        expect((await ledger.read(id)).status).toBe("dispatching")
        const recovered = await api.post(path, { refund_id: "fixture-native-proof-preferred" }, { headers })
        expect(recovered.data.intent).toMatchObject({ status: "succeeded" })
        expect(gateway.refundReads).toHaveLength(beforeReads)
        expect(gateway.refundWrites.filter(({ invoice }) => invoice === id)).toHaveLength(1)
        const cancellation = await api.post(`/admin/orders/${payment.linked_order_id}/cancel`, {}, { headers, validateStatus: () => true })
        expect(cancellation.status).toBeGreaterThanOrEqual(400)
        expect(cancellation.data.message).toMatch(/verified settlement/i)
      })

      it("retains a lost refund response and reconciles only from matching read-only evidence", async () => {
        const payment = await capturedPayPalPayment(getContainer())
        const prepare = () => api.post("/admin/refund-intents", {
          payment_id: payment.id, business_key: randomUUID(), amount: "5.00",
        }, { headers, validateStatus: () => true })
        const prepared = await prepare()
        expect(prepared.status).toBe(200)
        const id = prepared.data.intent.id
        const path = `/admin/refund-intents/${id}`
        const execute = () => api.post(`${path}/execute`, {}, { headers, validateStatus: () => true })
        gateway.lostResponses.add(id)
        const first = await execute()
        expect(first.status).toBe(200)
        expect(first.data.intent.status).toBe("unknown")
        expect((await execute()).data.intent.status).toBe("unknown")
        expect((await prepare()).status).toBe(409)
        const writes = gateway.refundWrites.filter(({ invoice }) => invoice === id)
        expect(writes).toHaveLength(1)
        const bad = await api.post(`${path}/reconcile`, { refund_id: "fixture-unrelated-refund" }, { headers, validateStatus: () => true })
        expect(bad.status).toBe(409)
        expect((await prepare()).status).toBe(409)
        const result = await api.post(`${path}/reconcile`, { refund_id: writes[0].id }, { headers, validateStatus: () => true })
        expect(result.status).toBe(200)
        expect(result.data.intent).toMatchObject({ status: "succeeded", external_refund_id: writes[0].id })
        expect(gateway.refundWrites.filter(({ invoice }) => invoice === id)).toHaveLength(1)
        expect(gateway.refundReads.filter((refundId) => refundId === writes[0].id).length).toBeGreaterThan(0)
      })

      it("allows admins to read and cancel an unclaimed intent without touching the gateway", async () => {
        const payment = await capturedPayPalPayment(getContainer())
        const response = await api.post("/admin/refund-intents", {
          payment_id: payment.id, business_key: randomUUID(), amount: "5.00", note: "operator fixture",
        }, { headers, validateStatus: () => true })
        expect(response.status).toBe(200)
        const { id } = response.data.intent
        const path = `/admin/refund-intents/${id}`
        const details = await api.get(path, { headers, validateStatus: () => true })
        expect(details.status).toBe(200)
        expect(details.data.intent).toMatchObject({ id, note: "operator fixture", status: "prepared" })
        const list = await api.get(`/admin/refund-intents?payment_id=${payment.id}&limit=5`, { headers })
        expect(list.data.intents.map((intent: { id: string }) => intent.id)).toEqual([id])
        const cancelled = await api.post(`${path}/cancel`, {}, { headers })
        expect(cancelled.data.intent.status).toBe("cancelled")
        const replay = await api.post(`${path}/execute`, {}, { headers })
        expect(replay.data.intent.status).toBe("cancelled")
        expect(gateway.refundWrites.filter(({ invoice }) => invoice === id)).toHaveLength(0)
      })

      it("cancels a generated native order with no payment collections", async () => {
        const orders = getContainer().resolve(Modules.ORDER)
        const original = await orders.createOrders({ currency_code: "usd" })
        expect(original.id).toMatch(/^order_/)
        const response = await api.post(`/admin/orders/${original.id}/cancel`, {}, { headers, validateStatus: () => true })
        expect(response.status).toBe(200)
        const updated = await orders.retrieveOrder(original.id)
        expect(updated.status).toBe("canceled")
      })
    })
  },
})
