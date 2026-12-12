import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import test from "node:test"
import { fileURLToPath } from "node:url"

const backendDir = new URL("../../maikede-backend/apps/backend/", import.meta.url)
const requireBackend = createRequire(new URL("package.json", backendDir))
const tsBackend = requireBackend("typescript")
const moduleCache = new Map()

function loadBackendModule(url) {
  const filename = fileURLToPath(url)
  if (moduleCache.has(filename)) return moduleCache.get(filename).exports
  const mod = { exports: {} }
  moduleCache.set(filename, mod)
  const { outputText } = tsBackend.transpileModule(readFileSync(url, "utf8"), {
    fileName: filename,
    compilerOptions: {
      experimentalDecorators: true,
      module: tsBackend.ModuleKind.CommonJS,
      target: tsBackend.ScriptTarget.ES2022,
    },
  })
  const resolveDep = (specifier) => {
    if (!specifier.startsWith(".")) return createRequire(url)(specifier)
    const candidate = new URL(specifier.endsWith(".ts") ? specifier : `${specifier}.ts`, url)
    return existsSync(candidate)
      ? loadBackendModule(candidate)
      : loadBackendModule(new URL(`${specifier}/index.ts`, url))
  }
  new Function("module", "exports", "require", outputText)(mod, mod.exports, resolveDep)
  return mod.exports
}

const customerTags = loadBackendModule(new URL("src/lib/customer-tags.ts", backendDir))
const couponEngine = loadBackendModule(new URL("src/lib/coupon-engine.ts", backendDir))
const memberPerms = loadBackendModule(new URL("src/api/admin/members/permission.ts", backendDir))
const middlewaresMod = loadBackendModule(new URL("src/api/middlewares.ts", backendDir))
const { requireOwnCustomer } = loadBackendModule(
  new URL("src/api/auth/customer-author.ts", backendDir)
)
const storeProfileRoute = loadBackendModule(
  new URL("src/api/store/customers/me/profile/route.ts", backendDir)
)
const storeRecommendationsRoute = loadBackendModule(
  new URL("src/api/store/recommendations/route.ts", backendDir)
)
const storeRedeemRoute = loadBackendModule(
  new URL("src/api/store/coupons/redeem/route.ts", backendDir)
)
const adminCouponsRoute = loadBackendModule(
  new URL("src/api/admin/coupons/route.ts", backendDir)
)
const adminCouponByIdRoute = loadBackendModule(
  new URL("src/api/admin/coupons/[id]/route.ts", backendDir)
)
const adminRecommendationsRoute = loadBackendModule(
  new URL("src/api/admin/recommendations/route.ts", backendDir)
)
const adminProfilesRoute = loadBackendModule(
  new URL("src/api/admin/customers/profiles/route.ts", backendDir)
)
const adminExportRoute = loadBackendModule(
  new URL("src/api/admin/customers/profiles/export/route.ts", backendDir)
)

function createMockRes() {
  const headers = {}
  let statusCode = 200
  let payload = null
  return {
    headers,
    getStatus: () => statusCode,
    getBody: () => payload,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v
    },
    status(code) {
      statusCode = code
      return this
    },
    json(data) {
      payload = data
      return this
    },
    send(data) {
      payload = data
      return this
    },
  }
}

function asAuthedCustomer(customerId, extra = {}) {
  const req = {
    header: () => undefined,
    auth_context: { actor_type: "customer", actor_id: customerId, auth_identity_id: `auth_${customerId}` },
    ...extra,
  }
  let mwError
  requireOwnCustomer(req, {}, (err) => {
    mwError = err
  })
  if (mwError) throw mwError
  return req
}

test("CSV sanitizer neutralizes control/Unicode-prefixed formula payloads, escapes quotes, strips CR/LF and scrubs legacy control metadata", () => {
  for (const payload of [
    "=CMD|' /C calc'!A0",
    "+SUM(A1:A2)",
    "-2+3",
    "@IMPORTXML(A1,A2)",
    "|/bin/sh",
    "\t=1+1",
    "\r+1+1",
    "\n-1+1",
    "\u0000@SUM(A1)",
    "\u0085=1+1",
    "\u200b=HYPERLINK(\"https://evil.example\")",
    "\ufeff=1+1",
    "\u00a0+1+1",
    "\u3000-1+1",
    "\u202e@evil",
  ]) {
    const cell = customerTags.sanitizeCsvCell(payload)
    assert.ok(
      cell.startsWith("\"'"),
      `Expected formula neutralization for ${JSON.stringify(payload)}, got ${cell}`
    )
    assert.equal(cell.includes("\r"), false)
    assert.equal(cell.includes("\n"), false)
    assert.equal(cell.includes("\u0000"), false)
  }

  const quotedWithNewlines = customerTags.sanitizeCsvCell("Acme \"Rain\"\r\nDivision\nHQ")
  assert.equal(quotedWithNewlines, "\"Acme \"\"Rain\"\" Division HQ\"")

  const compat = customerTags.readCompatibleCustomerProfile({
    phone: "+1-415\r\n555\u00000199",
    metadata: {
      company_name: "Dilee\r\nCorp\u0007\u0085",
      purchase_purpose: "enterprise_procurement",
      privacy_consent_accepted: true,
      privacy_policy_version: "2026-12-v1\u0000",
    },
  })
  assert.equal(compat.company_name, "Dilee Corp")
  assert.equal(compat.phone, "+1-415 555 0199")
  assert.equal(compat.privacy_policy_version, "2026-12-v1")
})

test("coupon engine enforces exact cent pro-rata conservation with zero-priced lines, rejects trimmed duplicate IDs, non-leap dates and stacking", () => {
  const alloc = couponEngine.allocateCouponDiscountAcrossLines(
    [
      { line_item_id: "free_gift", quantity: 2, unit_price_minor: 0 },
      { line_item_id: "umb_a", quantity: 1, unit_price_minor: 100 },
      { line_item_id: "umb_b", quantity: 1, unit_price_minor: 100 },
      { line_item_id: "umb_c", quantity: 1, unit_price_minor: 100 },
    ],
    100
  )
  assert.equal(alloc[0].discount_share_minor, 0)
  assert.equal(alloc[0].net_paid_line_minor, 0)
  assert.equal(
    alloc.reduce((acc, item) => acc + item.discount_share_minor, 0),
    100
  )
  assert.equal(
    alloc.reduce((acc, item) => acc + item.net_paid_line_minor, 0),
    200
  )
  assert.ok(alloc.every((item) => item.discount_share_minor <= item.gross_line_minor))

  const fullPct = couponEngine.evaluateCouponApplication({
    coupon: {
      id: "cpn_100",
      code: "FREE100",
      kind: "percentage",
      currency_code: "usd",
      min_subtotal_minor: 0,
      value_minor: 0,
      percentage_bps: 10_000,
      max_discount_minor: null,
      total_limit: 10,
      redeemed_count: 0,
      starts_at: "2024-02-29T00:00:00Z",
      ends_at: "2028-02-29T00:00:00Z",
      is_active: true,
    },
    currency_code: "usd",
    lines: [
      { line_item_id: "l1", quantity: 1, unit_price_minor: 1999 },
      { line_item_id: "l2", quantity: 2, unit_price_minor: 500 },
    ],
    nowMs: Date.parse("2026-12-12T00:00:00Z"),
  })
  assert.equal(fullPct.applicable, true)
  if (fullPct.applicable) {
    assert.equal(fullPct.discount_minor, 2999)
    assert.equal(fullPct.net_payable_minor, 0)
  }

  for (const badLines of [
    [
      { line_item_id: "dup_1", quantity: 1, unit_price_minor: 1000 },
      { line_item_id: " dup_1 ", quantity: 1, unit_price_minor: 1000 },
    ],
    [{ line_item_id: "l1", quantity: 0, unit_price_minor: 1000 }],
    [{ line_item_id: "l1", quantity: 1.5, unit_price_minor: 1000 }],
    [{ line_item_id: "l1", quantity: 1, unit_price_minor: -100 }],
    [{ line_item_id: "l1", quantity: 1, unit_price_minor: NaN }],
    [{ line_item_id: "l1", quantity: 1, unit_price_minor: 1000, extra: 1 }],
  ]) {
    const res = couponEngine.evaluateCouponApplication({
      coupon: {
        id: "cpn_1",
        code: "SAVE10",
        kind: "percentage",
        currency_code: "usd",
        min_subtotal_minor: 0,
        value_minor: 0,
        percentage_bps: 1000,
        max_discount_minor: null,
        total_limit: 10,
        redeemed_count: 0,
        starts_at: null,
        ends_at: null,
        is_active: true,
      },
      currency_code: "usd",
      lines: badLines,
    })
    assert.equal(res.applicable, false)
    assert.equal(res.reason, "invalid_input")
  }

  assert.equal(
    couponEngine.evaluateCouponApplication({
      coupon: {
        id: "cpn_1",
        code: "USD10",
        kind: "threshold_fixed",
        currency_code: "usd",
        min_subtotal_minor: 1000,
        value_minor: 500,
        percentage_bps: 0,
        max_discount_minor: null,
        total_limit: 10,
        redeemed_count: 0,
        starts_at: null,
        ends_at: null,
        is_active: true,
      },
      currency_code: "eur",
      lines: [{ line_item_id: "l1", quantity: 1, unit_price_minor: 2000 }],
    }).reason,
    "currency_mismatch"
  )

  assert.equal(
    couponEngine.evaluateCouponApplication({
      coupon: {
        id: "cpn_1",
        code: "USD10",
        kind: "threshold_fixed",
        currency_code: "usd",
        min_subtotal_minor: 1000,
        value_minor: 500,
        percentage_bps: 0,
        max_discount_minor: null,
        total_limit: 10,
        redeemed_count: 0,
        starts_at: null,
        ends_at: null,
        is_active: true,
      },
      currency_code: "usd",
      appliedCouponCount: 1,
      lines: [{ line_item_id: "l1", quantity: 1, unit_price_minor: 2000 }],
    }).reason,
    "stacking_not_allowed"
  )

  assert.ok(
    "error" in
      couponEngine.validateCouponCreatePayload({
        code: "LEAPBAD",
        kind: "percentage",
        percentage_bps: 1000,
        starts_at: "2025-02-29T00:00:00Z",
      })
  )
  assert.ok(
    "error" in
      couponEngine.validateCouponCreatePayload({
        code: "WINDOWBAD",
        kind: "percentage",
        percentage_bps: 1000,
        starts_at: "2026-12-20T00:00:00Z",
        ends_at: "2026-12-20T00:00:00Z",
      })
  )
})

test("coupon redemption rolls back redeemed_count on write failure, isolates dry_run, prevents cross-cart business_key spoofing and serializes cross-coupon same-key races", async () => {
  const coupons = new Map()
  const redemptions = []
  let failRedemptionWrite = false
  let cpnSeq = 0
  let redSeq = 0

  const scope = {
    resolve(token) {
      if (token === "member_marketing") {
        return {
          async createCouponRules(data) {
            const row = { id: `cpn_01J${++cpnSeq}`, ...data }
            coupons.set(row.id, row)
            return row
          },
          async listCouponRules(filter) {
            return [...coupons.values()].filter(
              (c) =>
                (filter.code === undefined || c.code === filter.code) &&
                (filter.id === undefined || c.id === filter.id)
            )
          },
          async updateCouponRules(patch) {
            const next = { ...coupons.get(patch.id), ...patch }
            coupons.set(patch.id, next)
            return next
          },
          async listCouponRedemptions(filter) {
            return redemptions.filter(
              (r) =>
                (filter.coupon_id === undefined || r.coupon_id === filter.coupon_id) &&
                (filter.customer_id === undefined || r.customer_id === filter.customer_id) &&
                (filter.business_key === undefined || r.business_key === filter.business_key)
            )
          },
          async createCouponRedemptions(data) {
            if (failRedemptionWrite) {
              throw new Error("Simulated coupon_redemption insert failure")
            }
            if (
              redemptions.some(
                (r) => r.customer_id === data.customer_id && r.business_key === data.business_key
              )
            ) {
              throw new Error("Unique constraint violation on customer_id + business_key")
            }
            const row = { id: `cprd_01J${++redSeq}`, ...data }
            redemptions.push(row)
            return row
          },
        }
      }
      if (token === "query") {
        return {
          async graph() {
            return { data: [] }
          },
        }
      }
      throw new Error(`Unexpected token: ${String(token)}`)
    },
  }

  const duplicateCreateRace = await Promise.allSettled([
    adminCouponsRoute.POST(
      {
        body: {
          code: "RACECODE",
          kind: "threshold_fixed",
          currency_code: "usd",
          min_subtotal_minor: 2000,
          value_minor: 500,
          total_limit: 2,
        },
        scope,
      },
      createMockRes()
    ),
    adminCouponsRoute.POST(
      {
        body: {
          code: "racecode",
          kind: "threshold_fixed",
          currency_code: "usd",
          min_subtotal_minor: 2000,
          value_minor: 500,
          total_limit: 2,
        },
        scope,
      },
      createMockRes()
    ),
  ])
  assert.equal(duplicateCreateRace.filter((r) => r.status === "fulfilled").length, 1)
  assert.equal(duplicateCreateRace.filter((r) => r.status === "rejected").length, 1)

  await adminCouponsRoute.POST(
    {
      body: {
        code: "SECOND10",
        kind: "percentage",
        percentage_bps: 1000,
        total_limit: 5,
      },
      scope,
    },
    createMockRes()
  )

  await assert.rejects(
    () =>
      storeRedeemRoute.POST(
        asAuthedCustomer("cus_1", {
          body: {
            code: "RACECODE",
            dry_run: "true",
            currency_code: "usd",
            lines: [{ line_item_id: "l1", quantity: 1, unit_price_minor: 3000 }],
          },
          scope,
        }),
        createMockRes()
      ),
    /dry_run must be a boolean/
  )

  const dryRes = createMockRes()
  await storeRedeemRoute.POST(
    asAuthedCustomer("cus_1", {
      body: {
        code: "RACECODE",
        dry_run: true,
        currency_code: "usd",
        lines: [{ line_item_id: "l1", quantity: 1, unit_price_minor: 3000 }],
      },
      scope,
    }),
    dryRes
  )
  assert.equal(dryRes.getStatus(), 200)
  assert.equal(dryRes.headers["vary"], "Authorization, Cookie")
  assert.equal([...coupons.values()][0].redeemed_count, 0)
  assert.equal(redemptions.length, 0)

  const sharedKey = "12121212-1212-4212-8212-121212121212"
  failRedemptionWrite = true
  await assert.rejects(
    () =>
      storeRedeemRoute.POST(
        asAuthedCustomer("cus_1", {
          body: {
            code: "RACECODE",
            business_key: sharedKey,
            currency_code: "usd",
            lines: [{ line_item_id: "l1", quantity: 1, unit_price_minor: 3000 }],
          },
          scope,
        }),
        createMockRes()
      ),
    /Simulated coupon_redemption insert failure/
  )
  assert.equal([...coupons.values()][0].redeemed_count, 0)

  failRedemptionWrite = false
  const crossCodeSameKey = await Promise.allSettled([
    storeRedeemRoute.POST(
      asAuthedCustomer("cus_1", {
        body: {
          code: "RACECODE",
          business_key: sharedKey,
          currency_code: "usd",
          lines: [{ line_item_id: "l1", quantity: 1, unit_price_minor: 3000 }],
        },
        scope,
      }),
      createMockRes()
    ),
    storeRedeemRoute.POST(
      asAuthedCustomer("cus_1", {
        body: {
          code: "SECOND10",
          business_key: sharedKey,
          currency_code: "usd",
          lines: [{ line_item_id: "l1", quantity: 1, unit_price_minor: 3000 }],
        },
        scope,
      }),
      createMockRes()
    ),
  ])
  assert.equal(crossCodeSameKey.filter((r) => r.status === "fulfilled").length, 1)
  assert.equal(crossCodeSameKey.filter((r) => r.status === "rejected").length, 1)
  assert.equal(redemptions.length, 1)

  const winnerCode = redemptions[0].coupon_code
  const exactReplayRes = createMockRes()
  await storeRedeemRoute.POST(
    asAuthedCustomer("cus_1", {
      body: {
        code: winnerCode,
        business_key: sharedKey,
        currency_code: "usd",
        lines: [{ line_item_id: "l1", quantity: 1, unit_price_minor: 3000 }],
      },
      scope,
    }),
    exactReplayRes
  )
  assert.equal(exactReplayRes.getStatus(), 200)
  assert.equal(exactReplayRes.getBody().idempotent, true)

  await assert.rejects(
    () =>
      storeRedeemRoute.POST(
        asAuthedCustomer("cus_1", {
          body: {
            code: winnerCode,
            business_key: sharedKey,
            currency_code: "usd",
            lines: [{ line_item_id: "l1", quantity: 1, unit_price_minor: 500 }],
          },
          scope,
        }),
        createMockRes()
      ),
    /business_key already belongs to a different coupon redemption/
  )

  await assert.rejects(
    () =>
      adminCouponByIdRoute.POST(
        { params: { id: "cpn_01J1" }, body: new Date(), scope },
        createMockRes()
      ),
    /accepts \{ is_active: boolean \}/
  )
})

test("P3 admin permissions default-deny, middleware matchers cover every route, built-in customer metadata spoofing is blocked and personalized store routes isolate caches", async () => {
  const routes = middlewaresMod.default.routes
  const hasMatcher = (matcher, method) =>
    routes.some(
      (r) =>
        r.matcher === matcher &&
        Array.isArray(r.methods) &&
        r.methods.includes(method)
    )

  for (const [matcher, method] of [
    ["/admin/member-policy", "GET"],
    ["/admin/member-policy", "POST"],
    ["/admin/customers/profiles", "GET"],
    ["/admin/customers/profiles/export", "GET"],
    ["/admin/recommendations", "GET"],
    ["/admin/recommendations", "POST"],
    ["/admin/recommendations/:id", "DELETE"],
    ["/admin/coupons", "GET"],
    ["/admin/coupons", "POST"],
    ["/admin/coupons/:id", "POST"],
    ["/store/customers", "POST"],
    ["/store/customers/me", "POST"],
    ["/store/customers/me/profile", "GET"],
    ["/store/customers/me/profile", "POST"],
    ["/store/coupons/redeem", "POST"],
    ["/store/recommendations", "GET"],
  ]) {
    assert.equal(hasMatcher(matcher, method), true, `Missing middleware matcher for ${method} ${matcher}`)
  }

  let metadataSpoofErr
  middlewaresMod.denyStoreCustomerMetadata(
    { body: { first_name: "Eve", metadata: { customer_tags: ["vip:gold"], account_type: "enterprise" } } },
    {},
    (err) => {
      metadataSpoofErr = err
    }
  )
  assert.ok(metadataSpoofErr instanceof Error)
  assert.match(metadataSpoofErr.message, /\/store\/customers\/me\/profile/)

  let cleanCustomerNext = false
  middlewaresMod.denyStoreCustomerMetadata(
    { body: { first_name: "Alice", phone: "+14155550101" } },
    {},
    (err) => {
      assert.equal(err, undefined)
      cleanCustomerNext = true
    }
  )
  assert.equal(cleanCustomerNext, true)

  const readBackup = process.env.MEMBER_OPERATOR_READ_IDS
  const writeBackup = process.env.MEMBER_OPERATOR_WRITE_IDS
  const exportBackup = process.env.MEMBER_OPERATOR_EXPORT_IDS
  try {
    delete process.env.MEMBER_OPERATOR_READ_IDS
    delete process.env.MEMBER_OPERATOR_WRITE_IDS
    delete process.env.MEMBER_OPERATOR_EXPORT_IDS

    const runGuard = async (guard, actorId, actorType = "user") => {
      let err
      await guard(
        { auth_context: { actor_type: actorType, actor_id: actorId, auth_identity_id: "auth_1" } },
        {},
        (e) => {
          err = e
        }
      )
      if (err) throw err
      return true
    }

    await assert.rejects(() => runGuard(memberPerms.readMembersMarketing, "user_1"), /permission is required/)
    await assert.rejects(() => runGuard(memberPerms.writeMembersMarketing, "user_1"), /permission is required/)
    await assert.rejects(() => runGuard(memberPerms.exportMemberProfiles, "user_1"), /permission is required/)

    process.env.MEMBER_OPERATOR_READ_IDS = "user_reader"
    process.env.MEMBER_OPERATOR_WRITE_IDS = "user_writer"
    process.env.MEMBER_OPERATOR_EXPORT_IDS = "user_exporter"

    assert.equal(await runGuard(memberPerms.readMembersMarketing, "user_reader"), true)
    await assert.rejects(() => runGuard(memberPerms.writeMembersMarketing, "user_reader"), /permission is required/)
    await assert.rejects(() => runGuard(memberPerms.exportMemberProfiles, "user_reader"), /permission is required/)
    await assert.rejects(() => runGuard(memberPerms.writeMembersMarketing, "user_exporter"), /permission is required/)
    await assert.rejects(() => runGuard(memberPerms.readMembersMarketing, "user_reader", "customer"), /signed-in admin user/)
  } finally {
    if (readBackup === undefined) delete process.env.MEMBER_OPERATOR_READ_IDS
    else process.env.MEMBER_OPERATOR_READ_IDS = readBackup
    if (writeBackup === undefined) delete process.env.MEMBER_OPERATOR_WRITE_IDS
    else process.env.MEMBER_OPERATOR_WRITE_IDS = writeBackup
    if (exportBackup === undefined) delete process.env.MEMBER_OPERATOR_EXPORT_IDS
    else process.env.MEMBER_OPERATOR_EXPORT_IDS = exportBackup
  }

  const storedCustomer = {
    id: "cus_01JSAFE",
    email: "member@example.com",
    phone: null,
    metadata: JSON.parse(
      '{"__proto__":{"polluted":1},"loyalty_tier":"platinum","customer_tags":["vip:gold","individual_buyer"]}'
    ),
  }
  const profileScope = {
    resolve(key) {
      if (key === "member_marketing") {
        return {
          async getEffectiveProfilePolicy() {
            return { ...customerTags.DEFAULT_MEMBER_PROFILE_POLICY, require_phone: true }
          },
          async listTagRecommendationRules() {
            return []
          },
        }
      }
      if (key === "query") {
        return {
          async graph() {
            return { data: [storedCustomer] }
          },
        }
      }
      if (key === "customer") {
        return {
          async updateCustomers(_id, patch) {
            Object.assign(storedCustomer, patch)
          },
        }
      }
      throw new Error(`Unexpected key: ${String(key)}`)
    },
  }

  await assert.rejects(
    () =>
      storeProfileRoute.POST(
        asAuthedCustomer("cus_01JSAFE", {
          body: {
            account_type: "individual",
            purchase_purpose: "personal_retail",
            privacy_consent_accepted: true,
            customer_tags: ["enterprise_buyer"],
          },
          scope: profileScope,
        }),
        createMockRes()
      ),
    /Unexpected profile field: customer_tags/
  )

  await assert.rejects(
    () =>
      storeProfileRoute.POST(
        asAuthedCustomer("cus_01JSAFE", {
          body: {
            account_type: "individual",
            purchase_purpose: "personal_retail",
            privacy_consent_accepted: true,
          },
          scope: profileScope,
        }),
        createMockRes()
      ),
    /phone is required/
  )

  const profileOkRes = createMockRes()
  await storeProfileRoute.POST(
    asAuthedCustomer("cus_01JSAFE", {
      body: {
        account_type: "enterprise",
        company_name: "Dilee Studio",
        purchase_purpose: "corporate_gifting",
        phone: "+1-415-555-0188",
        privacy_consent_accepted: true,
      },
      scope: profileScope,
    }),
    profileOkRes
  )
  assert.equal(profileOkRes.headers["cache-control"], "private, no-store")
  assert.equal(profileOkRes.headers["vary"], "Authorization, Cookie")
  assert.equal(storedCustomer.metadata.loyalty_tier, "platinum")
  assert.equal(Object.prototype.hasOwnProperty.call(storedCustomer.metadata, "__proto__"), false)
  assert.ok(storedCustomer.metadata.customer_tags.includes("vip:gold"))
  assert.ok(storedCustomer.metadata.customer_tags.includes("enterprise_buyer"))
  assert.equal(storedCustomer.metadata.customer_tags.includes("individual_buyer"), false)

  const guestRecRes = createMockRes()
  await storeRecommendationsRoute.GET(
    { header: () => undefined, scope: profileScope },
    guestRecRes
  )
  assert.equal(guestRecRes.headers["cache-control"], "private, no-store")
  assert.equal(guestRecRes.headers["vary"], "Authorization, Cookie")
  assert.equal(guestRecRes.getBody().segment, "guest")

  await assert.rejects(
    () =>
      storeRecommendationsRoute.GET(
        {
          header: (name) => (name === "x-customer-id" ? "cus_victim" : undefined),
          auth_context: { actor_type: "customer", actor_id: "cus_01JSAFE" },
          scope: profileScope,
        },
        createMockRes()
      ),
    /x-customer-id does not match/
  )

  assert.ok(
    "error" in
      adminRecommendationsRoute.validateRecommendationRuleBody({
        target_tag: "enterprise_buyer",
        title_en: "Valid\u0000Control",
        title_zh: "中文标题",
        product_handles: ["umbrella-1"],
      })
  )
  await assert.rejects(
    () => adminProfilesRoute.GET({ query: ["bad"], scope: profileScope }, createMockRes()),
    /Invalid query parameters/
  )
  await assert.rejects(
    () => adminExportRoute.GET({ query: ["bad"], scope: profileScope }, createMockRes()),
    /Invalid query parameters/
  )
})
