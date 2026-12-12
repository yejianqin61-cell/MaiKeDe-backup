import { assertRefundGuardSecret, signRefundAuthorization, verifyRefundAuthorization } from "../refund-authorization"

const secret = "fixture-refund-guard-key-32-bytes-or-more"
const now = 1800000000000
const params = { intent_id: "rfi_fixture", capture_id: "CAPTURE-1", amount: "5.00", currency_code: "usd", environment: "sandbox" as const, expires_at: now + 300000 }

it("matches the independently computed HMAC-SHA256 protocol vector", () => {
  const key = signRefundAuthorization(params, secret, now)
  expect(key).toBe("rf1.rfi_fixture.1800000300000.c38cb8a3b1256d40efb94bb5490c88eece1189bf97f5795943f66d960e11d29d")
  expect(signRefundAuthorization(params, secret, now)).toBe(key)
  expect(verifyRefundAuthorization(key, params, secret, { now })).toEqual({ intent_id: "rfi_fixture", expires_at: now + 300000 })
  expect(key.length).toBeLessThanOrEqual(255)
})

it.each([
  { capture_id: "CAPTURE-2" }, { amount: "6.00" }, { currency_code: "eur" }, { environment: "live" },
  { intent_id: "rfi_other" }, { expires_at: now + 299999 },
])("rejects authorization for a changed target %p", (override) => {
  const key = signRefundAuthorization(params, secret, now)
  expect(() => verifyRefundAuthorization(key, { ...params, ...override } as never, secret, { now })).toThrow(/authoriz/i)
})

it("does not let read-only expiry handling relax target or signature verification", () => {
  const key = signRefundAuthorization(params, secret, now)
  expect(() => verifyRefundAuthorization(key, params, secret, { now: params.expires_at + 1 })).toThrow(/expired|authoriz/i)
  expect(verifyRefundAuthorization(key, params, secret, { now: params.expires_at + 1, allowExpiredForRead: true })).toEqual({ intent_id: params.intent_id, expires_at: params.expires_at })
  expect(() => verifyRefundAuthorization(key, { ...params, amount: "6.00" }, secret, { now: params.expires_at + 1, allowExpiredForRead: true })).toThrow(/authoriz/i)
})

it.each(["", "short", " ".repeat(32), "x".repeat(4097)])("rejects unsafe guard secret %p", (key) => {
  expect(() => assertRefundGuardSecret(key)).toThrow(/guard|configuration/i)
})

it.each(["5", "5.0", "05.00", "0.00", "-5.00", "5.001", "Infinity"])("rejects noncanonical or invalid amount %p", (amount) => {
  expect(() => signRefundAuthorization({ ...params, amount }, secret, now)).toThrow()
})

it.each(["", "ordinary-business-key", "rf1.rfi_fixture.01.abc", `rf1.rfi_fixture.${now + 300000}.${"f".repeat(64)}`])("rejects malformed or forged key %p", (key) => {
  expect(() => verifyRefundAuthorization(key, params, secret, { now })).toThrow(/authoriz/i)
})

it("bounds intent identifiers, time windows and canonical target fields", () => {
  for (const override of [{ intent_id: "rfi_" + "x".repeat(81) }, { intent_id: "rfi.with.dots" }, { capture_id: "" }, { amount: "99999999999999999.99" }, { currency_code: "jpy" }, { expires_at: now - 1 }, { expires_at: now + 300001 }]) {
    expect(() => signRefundAuthorization({ ...params, ...override }, secret, now)).toThrow()
  }
})
