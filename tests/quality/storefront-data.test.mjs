import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import test from "node:test"
import { fileURLToPath } from "node:url"

const storefront = new URL("../../maikede-storefront/", import.meta.url)
const require = createRequire(new URL("package.json", storefront))
const typescript = require("typescript")

function loadModule(relativePath, dependencies) {
  const url = new URL(relativePath, storefront)
  const { outputText } = typescript.transpileModule(readFileSync(url, "utf8"), {
    fileName: fileURLToPath(url),
    compilerOptions: { module: typescript.ModuleKind.CommonJS },
  })
  const helper = { exports: {} }
  new Function("module", "exports", "require", outputText)(
    helper,
    helper.exports,
    dependencies ?? createRequire(url)
  )
  return helper.exports
}

const { getLineItemPrices } = loadModule("src/lib/util/line-item-pricing.ts")
const { getImagesForVariant } = loadModule("src/lib/util/product-images.ts")
const { getShippingOptionAmount, isShippingOptionAvailable, loadShippingPrices } =
  loadModule("src/lib/util/shipping-options.ts")

function loadFulfillment(fetch) {
  return loadModule("src/lib/data/fulfillment.ts", (specifier) => {
    if (specifier === "@lib/config") return { sdk: { client: { fetch } } }
    if (specifier === "./cookies") return { getAuthHeaders: async () => ({ "x-test-header": "fixture" }) }
    throw new Error(`Unexpected fulfillment dependency: ${specifier}`)
  })
}

const unavailablePrices = {
  total: null,
  originalTotal: null,
  unitTotal: null,
  originalUnitTotal: null,
  hasReducedPrice: false,
  discountPercentage: 0,
}

test("missing or invalid line-item amounts are unavailable rather than free", () => {
  for (const amount of [undefined, null, NaN, Infinity, -1, "0"]) {
    assert.deepEqual(
      getLineItemPrices({ quantity: 2, total: amount, original_total: amount }),
      unavailablePrices
    )
  }
})

test("a line item whose current price is zero can be genuinely free", () => {
  assert.deepEqual(getLineItemPrices({ quantity: 2, total: 0, original_total: 12 }), {
    total: 0,
    originalTotal: 12,
    unitTotal: 0,
    originalUnitTotal: 6,
    hasReducedPrice: true,
    discountPercentage: 100,
  })
})

test("line-item discounts preserve totals and unit amounts with a rounded percentage", () => {
  assert.deepEqual(getLineItemPrices({ quantity: 2, total: 13, original_total: 18 }), {
    total: 13,
    originalTotal: 18,
    unitTotal: 6.5,
    originalUnitTotal: 9,
    hasReducedPrice: true,
    discountPercentage: 28,
  })
})

test("one known line-item amount is not used to invent a discount or the other amount", () => {
  for (const item of [
    { quantity: 2, total: 12 },
    { quantity: 2, original_total: 12 },
    { quantity: 2, total: 0, original_total: 0 },
    { quantity: 2, total: 12, original_total: 0 },
  ]) {
    const prices = getLineItemPrices(item)
    assert.equal(prices.total, item.total ?? null)
    assert.equal(prices.originalTotal, item.original_total ?? null)
    assert.equal(prices.hasReducedPrice, false)
    assert.equal(prices.discountPercentage, 0)
  }
})

test("zero, negative, fractional or non-finite quantities do not produce unit prices", () => {
  for (const quantity of [0, -1, 1.5, NaN, Infinity]) {
    const prices = getLineItemPrices({ quantity, total: 12, original_total: 18 })
    assert.equal(prices.total, 12)
    assert.equal(prices.originalTotal, 18)
    assert.equal(prices.unitTotal, null)
    assert.equal(prices.originalUnitTotal, null)
  }
})

const front = { id: "front", url: "/front.png" }
const side = { id: "side", url: "/side.png" }
const detail = { id: "detail", url: "/detail.png" }

test("a product without gallery data returns no images", () => {
  assert.deepEqual(getImagesForVariant({ images: null, variants: null }), [])
  assert.deepEqual(
    getImagesForVariant({ images: null, variants: [{ id: "v1", images: [side] }] }, "v1"),
    []
  )
})

test("the product gallery remains available if a variant has no assigned images", () => {
  const gallery = [front, side]
  const product = {
    images: gallery,
    variants: [
      { id: "null", images: null },
      { id: "empty", images: [] },
    ],
  }
  for (const selected of [undefined, "unknown", "null", "empty"]) {
    assert.deepEqual(getImagesForVariant(product, selected), gallery)
  }
})

test("the selected variant restricts the gallery to its assigned product images", () => {
  const product = {
    images: [front, side, detail],
    variants: [
      { id: "v1", images: [detail, front, { id: "missing" }] },
      { id: "v2", images: [side] },
    ],
  }
  assert.deepEqual(getImagesForVariant(product, "v1"), [front, detail])
})

const calculated = (id) => ({ id, price_type: "calculated" })

test("a real zero delivery quote stays available without mistaking an unpriced option for free", () => {
  const freeDelivery = calculated("free-delivery")
  const flat = { id: "free-pickup", price_type: "flat", amount: 0 }
  const prices = { "free-delivery": 0 }
  assert.equal(getShippingOptionAmount(freeDelivery, prices), 0)
  assert.equal(isShippingOptionAvailable(freeDelivery, prices, false), true)
  assert.equal(isShippingOptionAvailable(freeDelivery, prices, true), false)
  assert.equal(getShippingOptionAmount(freeDelivery, {}), null)
  assert.equal(isShippingOptionAvailable(freeDelivery, {}, false), false)
  assert.equal(getShippingOptionAmount(flat, {}), 0)
  assert.equal(isShippingOptionAvailable(flat, {}, true), true)
  assert.equal(isShippingOptionAvailable({ ...flat, insufficient_inventory: true }, {}, false), false)
  for (const amount of [undefined, null, NaN, Infinity, -1, "0"]) {
    assert.equal(getShippingOptionAmount({ ...flat, amount }, {}), null)
    assert.equal(isShippingOptionAvailable({ ...flat, amount }, {}, false), false)
  }
})

test("quote failures do not affect valid methods or create free delivery", async () => {
  const quotes = await loadShippingPrices(
    [
      ...["rejected", "null", "wrong-id", "negative", "infinite", "free", "paid"].map(calculated),
      { id: "flat", price_type: "flat", amount: 7 },
    ],
    "cart-A",
    async (id) => {
      switch (id) {
        case "rejected": throw new Error("unavailable")
        case "null": return null
        case "wrong-id": return { id: "paid", amount: 0 }
        case "negative": return { id, amount: -1 }
        case "infinite": return { id, amount: Infinity }
        case "free": return { id, amount: 0 }
        case "paid": return { id, amount: 12.5 }
        default: return null
      }
    }
  )
  assert.deepEqual({ ...quotes }, { free: 0, paid: 12.5 })
  assert.equal(isShippingOptionAvailable(calculated("rejected"), quotes, false), false)
})

test("delivery quotes use the requested cart and never exceed four concurrent calls", async () => {
  const options = Array.from({ length: 9 }, (_, index) => calculated(`option-${index}`))
  options.push({ id: "flat", price_type: "flat", amount: 8 })
  const requests = []
  const queued = []
  let peakInFlight = 0
  const quotesPromise = loadShippingPrices(options, "cart-2", (id, cartId) => {
    requests.push({ id, cartId })
    return new Promise((resolve) => {
      queued.push(() => resolve({ id, amount: 3 }))
      peakInFlight = Math.max(peakInFlight, queued.length)
    })
  })
  for (let turn = 0; turn < options.length; turn++) {
    await new Promise((resolve) => setImmediate(resolve))
    if (!queued.length) break
    for (const finish of queued.splice(0)) finish()
  }
  assert.equal(requests.length, 9)
  assert.ok(peakInFlight <= 4, `Reached ${peakInFlight} concurrent calls`)
  assert.ok(requests.every(({ cartId }) => cartId === "cart-2"))
  assert.deepEqual(requests.map(({ id }) => id).sort(), options.slice(0, 9).map(({ id }) => id))
  assert.equal(Object.keys(await quotesPromise).length, 9)
})

test("the cart shipping options request is uncached and forwards the right cart and headers", async () => {
  const options = [{ id: "pickup", service_zone: { fulfillment_set: { type: "pickup" } } }]
  const { listCartShippingMethods } = loadFulfillment(async (url, request) => {
    assert.equal(url, "/store/shipping-options")
    assert.equal(request.method, "GET")
    assert.equal(request.cache, "no-store")
    assert.deepEqual(request.query, { cart_id: "cart-fixture" })
    assert.deepEqual(request.headers, { "x-test-header": "fixture" })
    return { shipping_options: options }
  })
  assert.deepEqual(await listCartShippingMethods("cart-fixture"), options)
})

test("the calculation request is uncached and returns a successful zero quote", async () => {
  const option = { id: "delivery", amount: 0 }
  const { calculatePriceForShippingOption } = loadFulfillment(async (url, request) => {
    assert.equal(url, "/store/shipping-options/delivery/calculate")
    assert.equal(request.method, "POST")
    assert.equal(request.cache, "no-store")
    assert.deepEqual(request.body, { cart_id: "cart-fixture", data: { recipient: "fixture" } })
    assert.deepEqual(request.headers, { "x-test-header": "fixture" })
    return { shipping_option: option }
  })
  assert.deepEqual(
    await calculatePriceForShippingOption("delivery", "cart-fixture", { recipient: "fixture" }),
    option
  )
})

test("failed shipping requests return no options or quote rather than a zero quote", async () => {
  const { listCartShippingMethods, calculatePriceForShippingOption } = loadFulfillment(async () => {
    throw new Error("shipping unavailable")
  })
  assert.equal(await listCartShippingMethods("cart-fixture"), null)
  assert.equal(await calculatePriceForShippingOption("delivery", "cart-fixture"), null)
})
