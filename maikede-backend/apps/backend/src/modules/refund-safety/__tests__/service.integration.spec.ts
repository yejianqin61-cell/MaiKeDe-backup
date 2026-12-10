import { randomUUID } from "node:crypto"
import { join } from "node:path"
import { moduleIntegrationTestRunner } from "@medusajs/test-utils"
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
    capture_id: "FIXTURE-CAPTURE",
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
  testSuite: ({ service }) => {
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
    })
  },
})
