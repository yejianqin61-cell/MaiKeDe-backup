import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import test from "node:test"
import vm from "node:vm"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const requireStorefront = createRequire(path.join(root, "maikede-storefront/package.json"))
const ts = requireStorefront("typescript")

function loadTsModule(relativePath) {
  const fullPath = path.join(root, relativePath)
  const source = readFileSync(fullPath, "utf8")
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  const mod = { exports: {} }
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: createRequire(fullPath),
    URL,
    encodeURIComponent,
  }
  vm.runInNewContext(compiled, sandbox, { filename: fullPath })
  return mod.exports
}

const bilingual = loadTsModule("maikede-storefront/src/lib/util/bilingual.ts")

test("localizedProductTitle and localizedProductDescription fall back cleanly when translation metadata is blank", () => {
  const sample = {
    title: "Solar Lantern",
    description: "Portable outdoor LED lantern",
    metadata: {
      title_zh: "  太阳能户外营地灯  ",
      description_zh: "防水长续航",
      title_en: "   ",
    },
  }
  assert.equal(bilingual.localizedProductTitle(sample, "zh"), "太阳能户外营地灯")
  assert.equal(bilingual.localizedProductDescription(sample, "zh"), "防水长续航")
  assert.equal(bilingual.localizedProductTitle(sample, "en"), "Solar Lantern")
  assert.equal(bilingual.localizedProductDescription(sample, "en"), "Portable outdoor LED lantern")
})

test("filterProductsByQuery matches bilingual metadata, handles and multi-term queries case-insensitively", () => {
  const catalog = [
    {
      id: "prod_1",
      title: "Windproof Golf Umbrella",
      handle: "golf-umbrella",
      description: "Double canopy storm umbrella",
      metadata: { title_zh: "双层防风高尔夫晴雨伞", description_zh: "黑胶防晒碳纤维伞骨" },
    },
    {
      id: "prod_2",
      title: "Desk Reading Lamp",
      handle: "desk-lamp",
      description: "Dimmable warm light",
      metadata: { title_zh: "护眼阅读台灯", description_zh: "三档调光" },
    },
  ]

  assert.deepEqual(
    bilingual.filterProductsByQuery(catalog, "晴雨伞 碳纤维").map((item) => item.id),
    ["prod_1"]
  )
  assert.deepEqual(
    bilingual.filterProductsByQuery(catalog, "DIMMABLE lamp").map((item) => item.id),
    ["prod_2"]
  )
  assert.equal(bilingual.filterProductsByQuery(catalog, "   ").length, 2)
})

test("normalizeStorePageNumber clamps zero, negative, fractional and non-numeric pages to 1", () => {
  for (const invalid of [undefined, null, "", "0", "-3", "1.5", "abc", "01", 0, -1, NaN, Infinity]) {
    assert.equal(bilingual.normalizeStorePageNumber(invalid), 1)
  }
  assert.equal(bilingual.normalizeStorePageNumber("3"), 3)
  assert.equal(bilingual.normalizeStorePageNumber(4), 4)
})

test("buildReviewMediaProxyPath and safeStorefrontHref enforce strict ID, token and URL boundaries", () => {
  const token = `rv1.1760000000000.${"f".repeat(64)}`
  assert.equal(
    bilingual.buildReviewMediaProxyPath("prod_01J", "rev_01J", 0, token),
    `/api/review-media/prod_01J/rev_01J/0?token=${encodeURIComponent(token)}`
  )
  assert.equal(bilingual.buildReviewMediaProxyPath("../prod", "rev_01J", 0, token), null)
  assert.equal(bilingual.buildReviewMediaProxyPath("prod_01J", "rev_01J", 3, token), null)
  assert.equal(bilingual.buildReviewMediaProxyPath("prod_01J", "rev_01J", 0, "bad"), null)

  assert.equal(bilingual.safeStorefrontHref("/categories/umbrellas"), "/categories/umbrellas")
  assert.equal(bilingual.safeStorefrontHref("https://dilee.example.com/promo"), "https://dilee.example.com/promo")
  assert.equal(bilingual.safeStorefrontHref("javascript:alert(1)", "/store"), "/store")
  assert.equal(bilingual.safeStorefrontHref("//evil.example.com", "/store"), "/store")
  assert.equal(bilingual.safeStorefrontHref("http://insecure.example.com", "/store"), "/store")
})
