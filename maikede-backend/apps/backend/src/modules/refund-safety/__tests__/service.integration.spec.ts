import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { MedusaModule } from "@medusajs/framework/modules-sdk"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { initModules, MockEventBusService, moduleIntegrationTestRunner } from "@medusajs/test-utils"
import { REFUND_SAFETY_MODULE } from ".."
import RefundBudget from "../models/refund-budget"
import RefundIntent from "../models/refund-intent"
import type RefundSafetyModuleService from "../service"

const dbName = process.env.MAIKEDE_TEST_DB_NAME
if (process.env.MAIKEDE_TEST_ISOLATED !== "1" || !/^maikede_test_refund_[a-f0-9]{24}$/.test(dbName ?? "")) {
  throw new Error("Run the refund module suite through the isolated PostgreSQL harness.")
}

jest.setTimeout(60_000)

function payment() {
  return {
    payment_id: `pay_${randomUUID()}`,
    capture_id: `FIXTURE-CAPTURE-${randomUUID()}`,
    currency_code: "usd" as const,
    environment: "sandbox" as const,
    captured_minor: "1999",
    native_refund_count: 0,
  }
}

moduleIntegrationTestRunner<RefundSafetyModuleService>({
  moduleName: REFUND_SAFETY_MODULE,
  resolve: "./src/modules/refund-safety",
  moduleModels: [RefundBudget, RefundIntent],
  pathToMigrations: join(__dirname, "../migrations"),
  dbName,
  testSuite: ({ service, medusaApp, dbConfig }) => {
    describe("refund intention reservation", () => {
      it("returns the same intent for a matching retry and rejects a changed amount", async () => {
        const input = { ...payment(), business_key: randomUUID(), amount_minor: "500" }
        const first = await service.prepare(input)
        const retry = await service.prepare(input)
        expect(first).toMatchObject({ status: "prepared", amount_minor: "500" })
        expect(retry.id).toBe(first.id)
        await expect(service.prepare({ ...input, amount_minor: "600" })).rejects.toMatchObject({ type: "conflict" })
        await expect(service.read(first.id)).resolves.toMatchObject({ amount_minor: "500", status: "prepared" })
      })

      it("allows only one competing reservation against a just-created payment budget", async () => {
        const snapshot = payment()
        const contenders = Array.from({ length: 8 }, () => ({ ...snapshot, business_key: randomUUID(), amount_minor: "1500" }))
        const results = await Promise.allSettled(contenders.map((input) => service.prepare(input)))
        expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1)
        const rejected = results.flatMap((result) => result.status === "rejected" ? [result.reason] : [])
        expect(rejected).toHaveLength(7)
        expect(rejected).toEqual(Array.from({ length: 7 }, () => expect.objectContaining({ type: "conflict" })))
      })

      it("grants precisely one dispatch claim and never renews its deadline", async () => {
        const intent = await service.prepare({ ...payment(), business_key: randomUUID(), amount_minor: "500" })
        const results = await Promise.all(Array.from({ length: 6 }, () => service.claim(intent.id)))
        const [granted] = results.filter(({ claimed }) => claimed)
        expect(results.filter(({ claimed }) => claimed)).toHaveLength(1)
        expect(granted.intent).toMatchObject({ status: "dispatching", attempt_id: expect.any(String), dispatch_expires_at: expect.any(Date) })
        for (const result of results) {
          expect(result.intent.attempt_id).toBe(granted.intent.attempt_id)
          expect(result.intent.dispatch_expires_at).toEqual(granted.intent.dispatch_expires_at)
        }
        await expect(service.read(intent.id)).resolves.toMatchObject({ status: "dispatching", attempt_id: granted.intent.attempt_id })
      })

      it("keeps an unknown attempt reserved and never grants another POST", async () => {
        const input = { ...payment(), business_key: randomUUID(), amount_minor: "500" }
        const first = await service.prepare(input)
        const { intent } = await service.claim(first.id)
        const attemptId = intent.attempt_id!
        await expect(service.markUnknown(first.id, randomUUID())).rejects.toMatchObject({ type: "conflict" })
        await expect(service.markUnknown(first.id, attemptId)).resolves.toMatchObject({ status: "unknown" })
        await expect(service.markUnknown(first.id, attemptId)).resolves.toMatchObject({ status: "unknown" })
        await expect(service.read(first.id)).resolves.toMatchObject({ status: "unknown", attempt_id: attemptId })
        await expect(service.claim(first.id)).resolves.toMatchObject({ claimed: false, intent: { status: "unknown" } })
        await expect(service.cancel(first.id)).rejects.toMatchObject({ type: "conflict" })
        await expect(service.prepare({ ...input, business_key: randomUUID() })).rejects.toMatchObject({ type: "conflict" })
      })

      it("settles a verified unknown attempt once and enforces the exact remaining amount", async () => {
        const input = { ...payment(), business_key: randomUUID(), amount_minor: "1000" }
        const first = await service.prepare(input)
        const { intent } = await service.claim(first.id)
        const evidence = { id: intent.id, attempt_id: intent.attempt_id!, external_refund_id: "VERIFIED-REFUND-1" }
        await service.markUnknown(intent.id, evidence.attempt_id)
        const results = await Promise.all(Array.from({ length: 4 }, () => service.finish(evidence)))
        for (const result of results) {
          expect(result).toMatchObject({ id: first.id, status: "succeeded", external_refund_id: evidence.external_refund_id })
        }
        await expect(service.finish({ ...evidence, external_refund_id: "OTHER-REFUND" })).rejects.toMatchObject({ type: "conflict" })
        await expect(service.prepare({ ...input, business_key: randomUUID(), amount_minor: "1000", native_refund_count: 1 })).rejects.toMatchObject({ type: "conflict" })
        await expect(service.prepare({ ...input, business_key: randomUUID(), amount_minor: "999", native_refund_count: 1 })).resolves.toMatchObject({ status: "prepared", amount_minor: "999" })
      })

      it("only cancels an unclaimed reservation and does not reuse the old key", async () => {
        const input = { ...payment(), business_key: randomUUID(), amount_minor: "1999" }
        const first = await service.prepare(input)
        await expect(service.cancel(first.id)).resolves.toMatchObject({ status: "cancelled" })
        const second = await service.prepare({ ...input, business_key: randomUUID() })
        await expect(service.cancel(first.id)).resolves.toMatchObject({ status: "cancelled" })
        await expect(service.prepare(input)).resolves.toMatchObject({ id: first.id, status: "cancelled" })
        await expect(service.claim(first.id)).resolves.toMatchObject({ claimed: false })
        await expect(service.claim(second.id)).resolves.toMatchObject({ claimed: true })
        await expect(service.cancel(second.id)).rejects.toMatchObject({ type: "conflict" })
      })

      it("never assigns the same provider refund identifier to two payments", async () => {
        const first = await service.prepare({ ...payment(), business_key: randomUUID(), amount_minor: "500" })
        const second = await service.prepare({ ...payment(), business_key: randomUUID(), amount_minor: "500" })
        const attempts = await Promise.all([service.claim(first.id), service.claim(second.id)])
        const results = await Promise.allSettled(attempts.map(({ intent }) => service.finish({ id: intent.id, attempt_id: intent.attempt_id!, external_refund_id: "SHARED-REFUND" })))
        expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1)
        expect(results.find(({ status }) => status === "rejected")).toMatchObject({ reason: { type: "conflict" } })
        const stored = await Promise.all([service.read(first.id), service.read(second.id)])
        expect(stored.map(({ status }) => status).sort()).toEqual(["dispatching", "succeeded"])
      })

      it("rejects adoption when native refund history already exists", async () => {
        const input = { ...payment(), business_key: randomUUID(), amount_minor: "500", native_refund_count: 1 }
        await expect(service.prepare(input)).rejects.toMatchObject({ type: "conflict" })
        await expect(service.listRefundBudgets({ payment_id: input.payment_id })).resolves.toEqual([])
      })

      it("does not bind a capture to a second budget in the same gateway environment", async () => {
        const snapshot = payment()
        await service.prepare({ ...snapshot, business_key: randomUUID(), amount_minor: "500" })
        await expect(service.prepare({ ...payment(), capture_id: snapshot.capture_id, business_key: randomUUID(), amount_minor: "500" })).rejects.toMatchObject({ type: "conflict" })
      })

      it("reloads an unknown attempt using a new module instance and independent database pool", async () => {
        const input = { ...payment(), business_key: randomUUID(), amount_minor: "500" }
        const prepared = await service.prepare(input)
        const { intent } = await service.claim(prepared.id)
        await service.markUnknown(intent.id, intent.attempt_id!)
        const original = medusaApp.modules[REFUND_SAFETY_MODULE]
        const modulesConfig = { [REFUND_SAFETY_MODULE]: { resolve: "./src/modules/refund-safety" } }
        MedusaModule.clearInstances()
        const { medusaApp: reloadedApp, shutdown } = await initModules({
          modulesConfig,
          databaseConfig: dbConfig,
          cwd: process.cwd(),
          injectedDependencies: {
            [ContainerRegistrationKeys.LOGGER]: console,
            [ContainerRegistrationKeys.CONFIG_MODULE]: { modules: modulesConfig },
            [Modules.EVENT_BUS]: new MockEventBusService(),
          },
        })
        try {
          const reloaded: RefundSafetyModuleService = reloadedApp.modules[REFUND_SAFETY_MODULE]
          expect(reloaded).not.toBe(original)
          await expect(reloaded.read(intent.id)).resolves.toMatchObject({ status: "unknown", attempt_id: intent.attempt_id })
          await expect(reloaded.claim(intent.id)).resolves.toMatchObject({ claimed: false })
          await expect(reloaded.prepare({ ...input, business_key: randomUUID() })).rejects.toMatchObject({ type: "conflict" })
        } finally {
          await shutdown()
        }
      })
    })
  },
})
