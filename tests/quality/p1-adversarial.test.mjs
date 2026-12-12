import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { deflateRawSync } from "node:zlib"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const backendDir = new URL("../../maikede-backend/apps/backend/", import.meta.url)
const storefrontDir = new URL("../../maikede-storefront/", import.meta.url)
const requireBackend = createRequire(new URL("package.json", backendDir))
const requireStorefront = createRequire(new URL("package.json", storefrontDir))
const tsBackend = requireBackend("typescript")
const tsStorefront = requireStorefront("typescript")
const moduleCache = new Map()

function loadTsModule(url, tsInstance) {
  const filename = fileURLToPath(url)
  if (moduleCache.has(filename)) return moduleCache.get(filename).exports
  const mod = { exports: {} }
  moduleCache.set(filename, mod)
  const { outputText } = tsInstance.transpileModule(readFileSync(url, "utf8"), {
    fileName: filename,
    compilerOptions: {
      experimentalDecorators: true,
      module: tsInstance.ModuleKind.CommonJS,
      target: tsInstance.ScriptTarget.ES2022,
    },
  })
  const resolveDep = (specifier) => {
    if (!specifier.startsWith(".")) return createRequire(url)(specifier)
    const candidate = new URL(specifier.endsWith(".ts") ? specifier : `${specifier}.ts`, url)
    return existsSync(candidate)
      ? loadTsModule(candidate, tsInstance)
      : loadTsModule(new URL(`${specifier}/index.ts`, url), tsInstance)
  }
  new Function("module", "exports", "require", outputText)(mod, mod.exports, resolveDep)
  return mod.exports
}

const siteOpsContract = loadTsModule(new URL("src/lib/site-ops-contract.ts", backendDir), tsBackend)
const adminSiteOpsRoute = loadTsModule(new URL("src/api/admin/site-ops/route.ts", backendDir), tsBackend)
const storeSiteOpsRoute = loadTsModule(new URL("src/api/store/site-ops/route.ts", backendDir), tsBackend)
const { xlsxToCsv } = loadTsModule(new URL("src/scripts/lib/xlsx-to-csv.ts", backendDir), tsBackend)
const bilingual = loadTsModule(new URL("src/lib/util/bilingual.ts", storefrontDir), tsStorefront)
const reviewMediaProxy = loadTsModule(
  new URL("src/app/api/review-media/[productId]/[reviewId]/[index]/route.ts", storefrontDir),
  tsStorefront
)

const validToken = `rv1.1760000000000.${"a".repeat(64)}`
const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const jpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46])
const webpHeader = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4, 1), Buffer.from("WEBP"), Buffer.from([9, 9])])

function buildSyntheticZip(entries, { cdOffsetOverride, entryCountOverride, localOffsetOverride } = {}) {
  const localParts = []
  const cdParts = []
  let offset = 0

  for (const item of entries) {
    const nameBuf = Buffer.from(item.name, "utf8")
    const payload = item.method === 8 ? deflateRawSync(item.data) : item.data
    const declaredCompressedSize = item.compressedSizeOverride ?? payload.length
    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0, 6)
    localHeader.writeUInt16LE(item.method, 8)
    localHeader.writeUInt32LE(declaredCompressedSize, 18)
    localHeader.writeUInt32LE(item.data.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    const recordLocalOffset = localOffsetOverride ?? offset
    localParts.push(localHeader, nameBuf, payload)
    offset += 30 + nameBuf.length + payload.length

    const cdHeader = Buffer.alloc(46)
    cdHeader.writeUInt32LE(0x02014b50, 0)
    cdHeader.writeUInt16LE(20, 4)
    cdHeader.writeUInt16LE(20, 6)
    cdHeader.writeUInt16LE(item.method, 10)
    cdHeader.writeUInt32LE(declaredCompressedSize, 20)
    cdHeader.writeUInt32LE(item.data.length, 24)
    cdHeader.writeUInt16LE(nameBuf.length, 28)
    cdHeader.writeUInt16LE(0, 30)
    cdHeader.writeUInt16LE(0, 32)
    cdHeader.writeUInt32LE(recordLocalOffset, 42)
    cdParts.push(cdHeader, nameBuf)
  }

  const cdBuffer = Buffer.concat(cdParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  const count = entryCountOverride ?? entries.length
  eocd.writeUInt16LE(count, 8)
  eocd.writeUInt16LE(count, 10)
  eocd.writeUInt32LE(cdBuffer.length, 12)
  eocd.writeUInt32LE(cdOffsetOverride ?? offset, 16)

  return Buffer.concat([...localParts, cdBuffer, eocd])
}

function makeProxyRequest(search = `?token=${validToken}`) {
  return {
    nextUrl: new URL(`http://storefront.local/api/review-media/prod_01J/rev_01J/0${search}`),
  }
}

test("review-media proxy blocks MEDUSA_BACKEND_URL SSRF/query-fragment injection, duplicate tokens and invalid route params before fetching", async () => {
  const originalFetch = globalThis.fetch
  const originalBase = process.env.MEDUSA_BACKEND_URL
  let fetchCalls = 0
  globalThis.fetch = async () => {
    fetchCalls++
    return new Response(pngHeader, { status: 200, headers: { "Content-Type": "image/png" } })
  }

  try {
    process.env.MEDUSA_BACKEND_URL = "http://127.0.0.1:9000"
    for (const [params, search] of [
      [{ productId: "../prod_01J", reviewId: "rev_01J", index: "0" }, `?token=${validToken}`],
      [{ productId: "prod_01J", reviewId: "rev_01J", index: "3" }, `?token=${validToken}`],
      [{ productId: "prod_01J", reviewId: "rev_01J", index: "-0" }, `?token=${validToken}`],
      [{ productId: "prod_01J", reviewId: "rev_01J", index: "0" }, `?token=${validToken}&token=${validToken}`],
      [{ productId: "prod_01J", reviewId: "rev_01J", index: "0" }, `?token=${validToken.toUpperCase()}`],
    ]) {
      const res = await reviewMediaProxy.GET(makeProxyRequest(search), { params: Promise.resolve(params) })
      assert.equal(res.status, 404)
    }
    assert.equal(fetchCalls, 0)

    for (const badBackendBase of [
      "file:///etc/passwd",
      "ftp://internal.local:21",
      "http://user:pass@backend.local:9000",
      "http://backend.local:9000?pollute=1",
      "http://backend.local:9000#fragment",
      "http://backend.local:9000/api/..",
      "http://backend.local:9000/\u0007",
      "http://backend.local:9000\\evil",
    ]) {
      process.env.MEDUSA_BACKEND_URL = badBackendBase
      const res = await reviewMediaProxy.GET(makeProxyRequest(), {
        params: Promise.resolve({ productId: "prod_01J", reviewId: "rev_01J", index: "0" }),
      })
      assert.equal(res.status, 404, `Expected 404 for bad MEDUSA_BACKEND_URL: ${badBackendBase}`)
    }
    assert.equal(fetchCalls, 0)
  } finally {
    globalThis.fetch = originalFetch
    if (originalBase === undefined) delete process.env.MEDUSA_BACKEND_URL
    else process.env.MEDUSA_BACKEND_URL = originalBase
  }
})

test("review-media proxy aborts >5 MiB chunked streams without reading unbounded payloads, checks magic bytes and handles abort errors", async () => {
  const originalFetch = globalThis.fetch
  const originalBase = process.env.MEDUSA_BACKEND_URL
  process.env.MEDUSA_BACKEND_URL = "http://127.0.0.1:9000"

  try {
    let chunksPulled = 0
    let streamCancelled = false
    const chunkSize = 64 * 1024
    const maxChunksBeforeLimit = Math.floor((5 * 1024 * 1024) / chunkSize) + 1

    globalThis.fetch = async () => {
      const body = new ReadableStream({
        pull(controller) {
          chunksPulled++
          const buf = new Uint8Array(chunkSize)
          if (chunksPulled === 1) buf.set(pngHeader, 0)
          controller.enqueue(buf)
        },
        cancel() {
          streamCancelled = true
        },
      })
      return new Response(body, { status: 200, headers: { "Content-Type": "image/png" } })
    }

    const oversizeRes = await reviewMediaProxy.GET(makeProxyRequest(), {
      params: Promise.resolve({ productId: "prod_01J", reviewId: "rev_01J", index: "0" }),
    })
    assert.equal(oversizeRes.status, 404)
    assert.equal(streamCancelled, true)
    assert.ok(chunksPulled >= maxChunksBeforeLimit && chunksPulled <= maxChunksBeforeLimit + 1)

    for (const [mimeType, payload, extraHeaders] of [
      ["image/png", Buffer.from("<html><script>alert(1)</script></html>"), {}],
      ["image/png", jpegHeader, {}],
      ["image/jpeg", pngHeader, {}],
      ["image/webp", pngHeader, {}],
      ["image/png", pngHeader, { "Content-Length": String(5 * 1024 * 1024 + 1) }],
      ["image/png", pngHeader, { "Content-Length": "012" }],
    ]) {
      globalThis.fetch = async () =>
        new Response(payload, {
          status: 200,
          headers: { "Content-Type": mimeType, ...extraHeaders },
        })
      const badRes = await reviewMediaProxy.GET(makeProxyRequest(), {
        params: Promise.resolve({ productId: "prod_01J", reviewId: "rev_01J", index: "0" }),
      })
      assert.equal(badRes.status, 404)
    }

    globalThis.fetch = async (_url, init) => {
      assert.ok(init?.signal instanceof AbortSignal)
      const abortErr = new Error("Upstream timed out")
      abortErr.name = "AbortError"
      throw abortErr
    }
    const abortedRes = await reviewMediaProxy.GET(makeProxyRequest(), {
      params: Promise.resolve({ productId: "prod_01J", reviewId: "rev_01J", index: "0" }),
    })
    assert.equal(abortedRes.status, 404)

    globalThis.fetch = async () => {
      let idx = 0
      const body = new ReadableStream({
        pull(controller) {
          if (idx < webpHeader.length) {
            controller.enqueue(new Uint8Array([webpHeader[idx++]]))
          } else {
            controller.close()
          }
        },
      })
      return new Response(body, { status: 200, headers: { "Content-Type": "image/webp; charset=binary" } })
    }
    const okRes = await reviewMediaProxy.GET(makeProxyRequest(), {
      params: Promise.resolve({ productId: "prod_01J", reviewId: "rev_01J", index: "0" }),
    })
    assert.equal(okRes.status, 200)
    assert.equal(okRes.headers.get("content-type"), "image/webp")
    assert.equal(okRes.headers.get("cache-control"), "no-store")
    assert.equal(okRes.headers.get("x-content-type-options"), "nosniff")
    assert.deepEqual(Buffer.from(await okRes.arrayBuffer()), webpHeader)
  } finally {
    globalThis.fetch = originalFetch
    if (originalBase === undefined) delete process.env.MEDUSA_BACKEND_URL
    else process.env.MEDUSA_BACKEND_URL = originalBase
  }
})

test("site-ops URL, timestamp, prototype-pollution and Admin/Store query array boundaries hold under adversarial inputs", async () => {
  for (const unsafeUrl of [
    "/../admin",
    "/store/../../etc",
    "/..",
    "/..?next=1",
    "/store with space",
    "/store\u0085nel",
    "/store\u202eexe.png",
    "https://evil.example.com./phish",
    "https://evil.example.com/path with space",
    "https://user@evil.example.com/x",
    "http://evil.example.com/x",
    "//evil.example.com/x",
    "javascript:alert(1)",
  ]) {
    assert.equal(siteOpsContract.isSafeSiteOpUrl(unsafeUrl, 512), false, `Expected backend URL rejection: ${unsafeUrl}`)
    assert.equal(bilingual.safeStorefrontHref(unsafeUrl, "/fallback"), "/fallback", `Expected storefront href fallback: ${unsafeUrl}`)
  }

  const longCdnImage = `https://cdn.dilee.example.com/assets/${"a".repeat(700)}.webp`
  assert.equal(siteOpsContract.isSafeSiteOpUrl(longCdnImage, 1024), true)
  assert.equal(bilingual.safeStorefrontHref(longCdnImage, "", 1024), longCdnImage)
  assert.equal(bilingual.safeStorefrontHref("https://xn--fiqs8s.example.com/promo", "/store"), "https://xn--fiqs8s.example.com/promo")

  assert.equal(siteOpsContract.parseIsoTimestamp("2025-02-29T00:00:00Z"), "invalid")
  assert.equal(siteOpsContract.parseIsoTimestamp("2100-02-29T00:00:00Z"), "invalid")
  assert.ok(siteOpsContract.parseIsoTimestamp("2024-02-29T00:00:00Z") instanceof Date)
  assert.ok(siteOpsContract.parseIsoTimestamp("2000-02-29T00:00:00Z") instanceof Date)
  assert.equal(siteOpsContract.parseIsoTimestamp("0000-02-29T00:00:00Z"), "invalid")
  assert.equal(siteOpsContract.parseIsoTimestamp("2026-12-12T00:00:00-00:00"), "invalid")
  assert.equal(siteOpsContract.parseIsoTimestamp("2026-12-12T00:00:00+24:00"), "invalid")
  assert.equal(siteOpsContract.parseIsoTimestamp("2026-12-12T00:00:00+14:01"), "invalid")
  assert.equal(siteOpsContract.parseIsoTimestamp("2026-12-12T00:00:00-15:00"), "invalid")
  assert.ok(siteOpsContract.parseIsoTimestamp("2026-12-12T00:00:00+14:00") instanceof Date)
  assert.equal(siteOpsContract.parseIsoTimestamp("   "), null)

  const protoPayload = JSON.parse('{"__proto__":{"polluted":true},"type":"banner","title_en":"Promo"}')
  assert.ok("error" in siteOpsContract.validateSiteOpCreate(protoPayload))
  assert.ok("error" in siteOpsContract.validateSiteOpCreate({ constructor: "x", type: "banner", title_en: "Promo" }))

  for (const badAdminQuery of [
    [],
    { limit: ["10"] },
    { limit: ["10", "20"] },
    { limit: "010" },
    { limit: "0" },
    { limit: "101" },
    { offset: ["0"] },
    { offset: "00" },
    { type: ["banner"] },
    { type: "__proto__" },
  ]) {
    assert.ok("error" in siteOpsContract.parseAdminSiteOpsQuery(badAdminQuery))
  }

  const noopRes = { setHeader() {}, json() {} }
  await assert.rejects(
    () => adminSiteOpsRoute.GET({ query: { limit: ["10"] }, scope: {} }, noopRes),
    /Invalid limit/
  )
  await assert.rejects(
    () => storeSiteOpsRoute.GET({ query: { type: ["banner", "topic"] }, scope: {} }, noopRes),
    /Invalid site_op type filter/
  )
  await assert.rejects(
    () => storeSiteOpsRoute.GET({ query: { category_handle: ["umbrellas", "lamps"] }, scope: {} }, noopRes),
    /Invalid category_handle filter/
  )
  await assert.rejects(
    () => storeSiteOpsRoute.GET({ query: { category_handle: "../escape" }, scope: {} }, noopRes),
    /Invalid category_handle filter/
  )

  const projected = siteOpsContract.toPublicSiteOp({
    id: "sops_01J",
    type: "category_rec",
    title_en: "Rain",
    category_handle: "../../bad\\handle",
    link_url: "/../escape",
  })
  assert.equal(projected.category_handle, null)
  assert.equal(projected.link_url, null)
})

test("xlsxToCsv rejects zip-slip, out-of-bounds offsets, truncated entries, deflate zip-bombs, sparse-column bombs and invalid XML codepoints", () => {
  const validSheetXml = Buffer.from(
    `<worksheet><sheetData>` +
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>` +
      `<row r="2"><c r="A2" t="inlineStr"><is><t>umbrella-1&#x110000;&#0;</t></is></c><c r="B2" t="s"/></row>` +
      `</sheetData></worksheet>`,
    "utf8"
  )
  const validSharedXml = Buffer.from(
    `<sst><si><t>Product Handle</t></si><si><t>Product Title</t></si></sst>`,
    "utf8"
  )

  const cleanZip = buildSyntheticZip([
    { name: "xl/sharedStrings.xml", method: 8, data: validSharedXml },
    { name: "xl/worksheets/sheet1.xml", method: 8, data: validSheetXml },
  ])
  const decoded = xlsxToCsv(cleanZip, "clean.xlsx")
  assert.equal(decoded.rows, 1)
  assert.equal(decoded.csv, "Product Handle,Product Title\numbrella-1&#x110000;&#0;,\n")

  const badCdOffsetZip = buildSyntheticZip(
    [{ name: "xl/worksheets/sheet1.xml", method: 0, data: validSheetXml }],
    { cdOffsetOverride: 0xfffffff0 }
  )
  assert.throws(() => xlsxToCsv(badCdOffsetZip, "bad-cd.xlsx"), /corrupt \.xlsx container/)

  const badLocalOffsetZip = buildSyntheticZip(
    [{ name: "xl/worksheets/sheet1.xml", method: 0, data: validSheetXml }],
    { localOffsetOverride: 0x7ffffff0 }
  )
  assert.throws(() => xlsxToCsv(badLocalOffsetZip, "bad-local.xlsx"), /corrupt \.xlsx container/)

  const truncatedPayloadZip = buildSyntheticZip([
    {
      name: "xl/worksheets/sheet1.xml",
      method: 0,
      data: validSheetXml,
      compressedSizeOverride: validSheetXml.length + 500,
    },
  ])
  assert.throws(() => xlsxToCsv(truncatedPayloadZip, "truncated.xlsx"), /truncated entry payload/)

  const zipSlipWorkbook = buildSyntheticZip([
    { name: "../xl/worksheets/sheet1.xml", method: 0, data: validSheetXml },
  ])
  assert.throws(() => xlsxToCsv(zipSlipWorkbook, "zipslip.xlsx"), /unsafe zip entry path/)

  const sparseColumnBombXml = Buffer.from(
    `<worksheet><sheetData><row r="1"><c r="ZZZZZZ1"><v>1</v></c></row></sheetData></worksheet>`,
    "utf8"
  )
  const sparseColumnZip = buildSyntheticZip([
    { name: "xl/worksheets/sheet1.xml", method: 8, data: sparseColumnBombXml },
  ])
  assert.throws(() => xlsxToCsv(sparseColumnZip, "colbomb.xlsx"), /exceeds maximum column limit/)

  const twentyMegZeros = Buffer.alloc(17 * 1024 * 1024, 0x20)
  const zipBomb = buildSyntheticZip([
    { name: "xl/worksheets/sheet1.xml", method: 8, data: twentyMegZeros },
  ])
  assert.ok(zipBomb.length < 100 * 1024)
  assert.throws(() => xlsxToCsv(zipBomb, "bomb.xlsx"), /Cannot create a Buffer larger than|maxOutputLength|Output length exceed/i)
})
