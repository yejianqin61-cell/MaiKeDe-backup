import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { PassThrough, Readable } from "node:stream"
import test from "node:test"
import { fileURLToPath } from "node:url"

const backend = new URL("../../maikede-backend/apps/backend/", import.meta.url)
const requireBackend = createRequire(new URL("package.json", backend))
const typescript = requireBackend("typescript")
const moduleCache = new Map()

function loadBackendModule(url) {
  const filename = fileURLToPath(url)
  if (moduleCache.has(filename)) return moduleCache.get(filename).exports
  const mod = { exports: {} }
  moduleCache.set(filename, mod)
  const { outputText } = typescript.transpileModule(readFileSync(url, "utf8"), {
    fileName: filename,
    compilerOptions: {
      experimentalDecorators: true,
      module: typescript.ModuleKind.CommonJS,
      target: typescript.ScriptTarget.ES2022,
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

const {
  MAX_IMAGE_BYTES,
  MAX_REVIEW_REQUEST_BYTES,
  decodeImageDataUrl,
  exceedsReviewRequestByteLimit,
  validateReviewBody,
} = loadBackendModule(new URL("src/lib/review-input.ts", backend))
const {
  mintReviewMediaToken,
  reviewMediaType,
  verifyReviewMediaToken,
} = loadBackendModule(new URL("src/lib/review-public.ts", backend))
const { toPublicReview } = loadBackendModule(new URL("src/lib/review-store.ts", backend))
const { enforceReviewPayloadLimit } = loadBackendModule(new URL("src/api/middlewares.ts", backend))
const { GET: getReviewMedia } = loadBackendModule(
  new URL("src/api/store/products/[id]/reviews/[review_id]/media/[index]/route.ts", backend)
)
const { decodeReviewImages, runBoundedReviewCreation } = loadBackendModule(
  new URL("src/workflows/review.ts", backend)
)

const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46])
const webpBytes = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4, 1), Buffer.from("WEBP"), Buffer.from([1, 2])])
const pngDataUrl = `data:image/png;base64,${pngBytes.toString("base64")}`

function withSecret(secretValue, fn) {
  const previous = process.env.REVIEW_IMAGE_SECRET
  const restore = () => {
    if (previous === undefined) delete process.env.REVIEW_IMAGE_SECRET
    else process.env.REVIEW_IMAGE_SECRET = previous
  }
  if (secretValue === undefined) delete process.env.REVIEW_IMAGE_SECRET
  else process.env.REVIEW_IMAGE_SECRET = secretValue
  try {
    const result = fn()
    if (result && typeof result.then === "function") {
      return result.finally(restore)
    }
    restore()
    return result
  } catch (error) {
    restore()
    throw error
  }
}

function createMockSink() {
  const headers = {}
  const chunks = []
  const sink = new PassThrough()
  sink.on("data", (chunk) => chunks.push(Buffer.from(chunk)))
  Object.assign(sink, {
    setHeader(name, value) {
      headers[name.toLowerCase()] = value
    },
  })
  return { sink, headers, getBody: () => Buffer.concat(chunks) }
}

test("UTF-8 secret byte boundaries enforce 32..4096 bytes and reject whitespace-padded weak secrets", () => {
  const scope = {
    productId: "prod_01JADVERSARIAL",
    reviewId: "rev_01JADVERSARIAL",
    index: 0,
    key: "private-1-review.png",
  }
  const now = 1_760_000_000_000
  const emoji4B = "🔐"
  assert.equal(Buffer.byteLength(emoji4B, "utf8"), 4)

  withSecret(emoji4B.repeat(7) + "abc", () => {
    assert.equal(mintReviewMediaToken(scope, now), undefined)
  })

  const exact32Utf8 = emoji4B.repeat(8)
  assert.equal(Buffer.byteLength(exact32Utf8, "utf8"), 32)
  withSecret(exact32Utf8, () => {
    const token = mintReviewMediaToken(scope, now)
    assert.equal(typeof token, "string")
    assert.equal(verifyReviewMediaToken(scope, token, now), true)
  })

  const exact4096Utf8 = emoji4B.repeat(1024)
  assert.equal(Buffer.byteLength(exact4096Utf8, "utf8"), 4096)
  withSecret(exact4096Utf8, () => {
    const token = mintReviewMediaToken(scope, now)
    assert.equal(typeof token, "string")
    assert.equal(verifyReviewMediaToken(scope, token, now), true)
  })

  withSecret(`${exact4096Utf8}x`, () => {
    assert.equal(mintReviewMediaToken(scope, now), undefined)
  })

  const paddedWeakSecret = `x${" ".repeat(40)}`
  assert.ok(Buffer.byteLength(paddedWeakSecret, "utf8") >= 32)
  withSecret(paddedWeakSecret, () => {
    assert.equal(mintReviewMediaToken(scope, now), undefined)
  })
})

test("media token verification resists NaN/non-integer clock bypass, TTL edges, uppercase hex and scope confusion", () => {
  const secret = "0123456789abcdef0123456789abcdef"
  const scope = {
    productId: "prod_01JCLOCKTEST",
    reviewId: "rev_01JCLOCKTEST",
    index: 1,
    key: "private-1-review.png",
  }
  const now = 1_760_000_000_000

  withSecret(secret, () => {
    const token = mintReviewMediaToken(scope, now)
    assert.ok(token)

    assert.equal(verifyReviewMediaToken(scope, token, NaN), false)
    assert.equal(verifyReviewMediaToken(scope, token, Infinity), false)
    assert.equal(verifyReviewMediaToken(scope, token, -Infinity), false)
    assert.equal(verifyReviewMediaToken(scope, token, now + 0.5), false)
    assert.equal(mintReviewMediaToken(scope, NaN), undefined)
    assert.equal(mintReviewMediaToken(scope, now + 0.25), undefined)
    assert.equal(mintReviewMediaToken(scope, 0), undefined)

    assert.equal(verifyReviewMediaToken(scope, token, now + 5 * 60 * 1000 - 1), true)
    assert.equal(verifyReviewMediaToken(scope, token, now + 5 * 60 * 1000), false)
    assert.equal(verifyReviewMediaToken(scope, token, now - 1), false)

    const upperHexToken = token.replace(/([a-f])/, (ch) => ch.toUpperCase())
    if (upperHexToken !== token) {
      assert.equal(verifyReviewMediaToken(scope, upperHexToken, now), false)
    }

    for (const invalidScope of [
      { ...scope, index: -1 },
      { ...scope, index: 3 },
      { ...scope, index: 1.5 },
      { ...scope, index: NaN },
      { ...scope, productId: "not_a_prod" },
      { ...scope, reviewId: "not_a_rev" },
      { ...scope, key: "../private-1-review.png" },
      { ...scope, key: "evil.svg" },
    ]) {
      assert.equal(mintReviewMediaToken(invalidScope, now), undefined)
      assert.equal(verifyReviewMediaToken(invalidScope, token, now), false)
    }
  })
})

test("reviewMediaType rejects path traversal, URLs, backslashes, control chars and dotfiles", () => {
  for (const maliciousKey of [
    "../secret.png",
    "a/../b.png",
    "./review.png",
    "/etc/passwd.png",
    "dir/sub/",
    "..\\secret.png",
    "dir\\review.png",
    "https://evil.example/track.png",
    "file:///etc/passwd.png",
    ".png",
    "dir/.png",
    ".hidden.jpg",
    "review..png",
    "review.png?token=1",
    "review.png#frag",
    " review.png",
    "review.png ",
    "review\r\n.png",
    "review\u0000.png",
    "review\u007f.png",
    `${"a".repeat(1021)}.png`,
    "",
    null,
    123,
  ]) {
    assert.equal(reviewMediaType(maliciousKey), undefined, `Expected rejection for key: ${String(maliciousKey)}`)
  }

  assert.equal(reviewMediaType("private-1-review.png"), "image/png")
  assert.equal(reviewMediaType("tenant/reviews/photo-1.JPEG"), "image/jpeg")
  assert.equal(reviewMediaType("private-9-photo.v2.WEBP"), "image/webp")
})

test("sparse and mixed non-image review.images keep media indices aligned with delivery ordinals", async () => {
  const secret = "0123456789abcdef0123456789abcdef"
  const sparseImages = Array(4)
  sparseImages[1] = "legacy-script.svg"
  sparseImages[2] = "private-2-valid.webp"
  sparseImages[3] = "private-3-overflow.png"

  await withSecret(secret, async () => {
    const projected = toPublicReview({
      id: "rev_01JSPARSE",
      product_id: "prod_01JSPARSE",
      rating: 5,
      title: "Sparse media alignment",
      content: "Only slot 2 is deliverable within the 3-image cap.",
      flagged: false,
      images: sparseImages,
      created_at: "2026-12-12T00:00:00.000Z",
    })

    assert.equal(projected.image_count, 1)
    assert.equal(projected.media.length, 1)
    assert.equal(projected.media[0].index, 2)

    const makeScope = () => ({
      resolve(tokenKey) {
        if (tokenKey === "review") {
          return {
            async listReviews() {
              return [{ id: "rev_01JSPARSE", product_id: "prod_01JSPARSE", status: "published", images: sparseImages }]
            },
          }
        }
        return {
          async getDownloadStream(key) {
            assert.equal(key, "private-2-valid.webp")
            return Readable.from([webpBytes])
          },
        }
      },
    })

    const okSink = createMockSink()
    await getReviewMedia(
      {
        params: { id: "prod_01JSPARSE", review_id: "rev_01JSPARSE", index: "2" },
        query: { token: projected.media[0].token },
        scope: makeScope(),
      },
      okSink.sink
    )
    assert.equal(okSink.headers["content-type"], "image/webp")
    assert.deepEqual(okSink.getBody(), webpBytes)

    for (const badOrdinal of ["0", "1", "3", "00", "+2", "-0", "0x2", "2e0"]) {
      const failSink = createMockSink()
      await assert.rejects(
        () =>
          getReviewMedia(
            {
              params: { id: "prod_01JSPARSE", review_id: "rev_01JSPARSE", index: badOrdinal },
              query: { token: projected.media[0].token },
              scope: makeScope(),
            },
            failSink.sink
          ),
        /Review image not found/
      )
      assert.equal(failSink.getBody().length, 0)
      assert.equal(failSink.headers["content-type"], undefined)
    }
  })
})

test("media route rejects multi-chunk oversize streams, magic-byte mismatches, non-Buffer chunks and mid-stream errors without partial body leak", async () => {
  const secret = "0123456789abcdef0123456789abcdef"
  const scope = {
    productId: "prod_01JSTREAM",
    reviewId: "rev_01JSTREAM",
    index: 0,
    key: "private-1-stream.png",
  }

  await withSecret(secret, async () => {
    const token = mintReviewMediaToken(scope)
    assert.ok(token)

    const runWithStream = async (streamFactory) => {
      let createdStream
      const mockSink = createMockSink()
      const req = {
        params: { id: scope.productId, review_id: scope.reviewId, index: "0" },
        query: { token },
        scope: {
          resolve(key) {
            if (key === "review") {
              return {
                async listReviews() {
                  return [{ id: scope.reviewId, product_id: scope.productId, status: "published", images: [scope.key] }]
                },
              }
            }
            return {
              async getDownloadStream() {
                createdStream = streamFactory()
                return createdStream
              },
            }
          },
        },
      }
      await getReviewMedia(req, mockSink.sink)
      return { mockSink, createdStream }
    }

    const byteByByte = await runWithStream(() => Readable.from([...pngBytes].map((b) => Buffer.from([b]))))
    assert.deepEqual(byteByByte.mockSink.getBody(), pngBytes)
    assert.equal(byteByByte.mockSink.headers["content-type"], "image/png")

    const chunkSize = 64 * 1024
    const chunkCount = Math.floor(MAX_IMAGE_BYTES / chunkSize)
    const multiChunkOversize = () => {
      let sent = 0
      return new Readable({
        read() {
          if (sent === 0) {
            sent++
            this.push(Buffer.concat([pngBytes, Buffer.alloc(chunkSize - pngBytes.length, 1)]))
          } else if (sent <= chunkCount) {
            sent++
            this.push(Buffer.alloc(chunkSize, 2))
          } else {
            this.push(null)
          }
        },
      })
    }

    const badStreams = [
      multiChunkOversize,
      () => Readable.from([Buffer.from("<html><script>alert(1)</script></html>")]),
      () => Readable.from([jpegBytes]),
      () => Readable.from([pngBytes, "unexpected-string-chunk"]),
      () => Readable.from([Buffer.alloc(0)]),
      () =>
        new Readable({
          read() {
            this.push(pngBytes)
            process.nextTick(() => this.destroy(new Error("private-disk-path-leak:/var/secret")))
          },
        }),
    ]

    for (const factory of badStreams) {
      let activeStream
      const sink = createMockSink()
      await assert.rejects(
        async () => {
          await getReviewMedia(
            {
              params: { id: scope.productId, review_id: scope.reviewId, index: "0" },
              query: { token },
              scope: {
                resolve(key) {
                  if (key === "review") {
                    return {
                      async listReviews() {
                        return [{ id: scope.reviewId, product_id: scope.productId, status: "published", images: [scope.key] }]
                      },
                    }
                  }
                  return {
                    async getDownloadStream() {
                      activeStream = factory()
                      return activeStream
                    },
                  }
                },
              },
            },
            sink.sink
          )
        },
        (err) => {
          assert.equal(err.message, "Review image not found")
          assert.doesNotMatch(err.message, /secret|disk/i)
          return true
        }
      )
      assert.equal(sink.getBody().length, 0)
      assert.equal(sink.headers["content-type"], undefined)
      assert.equal(activeStream.destroyed, true)
    }
  })
})

test("content-length validator rejects leading zeros, hex, scientific, plus, non-OWS whitespace and blank headers", () => {
  for (const allowed of [
    undefined,
    null,
    0,
    120,
    MAX_REVIEW_REQUEST_BYTES,
    "0",
    "120",
    " 120 ",
    "\t120\t",
    String(MAX_REVIEW_REQUEST_BYTES),
  ]) {
    assert.equal(exceedsReviewRequestByteLimit(allowed), false, `Expected allowed content-length: ${String(allowed)}`)
  }

  for (const rejected of [
    "",
    "   ",
    "\t",
    [""],
    [],
    ["10", "10"],
    "10, 10",
    "00",
    "0120",
    "0x10",
    "0X10",
    "1e5",
    "1E5",
    "+10",
    "-10",
    "-0",
    -0,
    -1,
    12.5,
    NaN,
    Infinity,
    "12.5",
    "\n120",
    "\r120",
    "120\r\n",
    "\u00a0120",
    "\v120",
    "\f120",
    String(MAX_REVIEW_REQUEST_BYTES + 1),
    MAX_REVIEW_REQUEST_BYTES + 1,
    "999999999999999999999999999999",
  ]) {
    assert.equal(exceedsReviewRequestByteLimit(rejected), true, `Expected rejected content-length: ${String(rejected)}`)
  }

  for (const headerValue of ["0x10", "1e5", "+10", "0100", "\n100", ""]) {
    let status = 0
    let nextRan = false
    enforceReviewPayloadLimit(
      { headers: { "content-length": headerValue } },
      { status: (code) => ({ json: () => { status = code } }) },
      () => { nextRan = true }
    )
    assert.equal(status, 413)
    assert.equal(nextRan, false)
  }
})

test("sparse images arrays, oversized base64 data URLs and non-plain objects are rejected before DB reservation", () => {
  const sparse = Array(2)
  sparse[1] = pngDataUrl

  const validated = validateReviewBody({
    product_id: "prod_1",
    rating: 5,
    title: "Tent",
    content: "Solid",
    images: sparse,
  })
  assert.ok("issues" in validated)
  assert.equal(validated.issues[0].path, "images.0")

  assert.throws(() => decodeReviewImages(sparse), /image must be a data URL string/)
  assert.throws(() => decodeReviewImages(null), /images must be an array/)

  const hugeFakeDataUrl = `data:image/png;base64,${"A".repeat(Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4)}`
  assert.match(decodeImageDataUrl(hugeFakeDataUrl), /exceeds/)

  assert.ok("issues" in validateReviewBody(new Date()))
  assert.ok("issues" in validateReviewBody(Object.create({ product_id: "prod_1" })))
})

test("workflow fails fast without leaking pending reservation if file module is unavailable and survives secondary cleanup errors", async () => {
  let reservations = 0
  let pendingDeletions = 0
  let fileDeletions = 0
  let productDismissals = 0
  let customerDismissals = 0
  let fileModuleAvailable = false

  const makeContainer = ({ failCustomerLink = false, failPublish = false, failCleanup = false } = {}) => ({
    resolve(key) {
      if (key === "query") {
        return {
          async graph({ entity }) {
            if (entity === "customer") return { data: [{ id: "cus_1" }] }
            if (entity === "product") return { data: [{ id: "prod_1" }] }
            if (entity === "order") return { data: [{ id: "ord_1", items: [{ product_id: "prod_1" }] }] }
            return { data: [] }
          },
        }
      }
      if (key === "review") {
        return {
          async createUniqueReview() {
            reservations++
            return { id: `rev_${reservations}` }
          },
          async publishReservedReview() {
            if (failPublish) throw new Error("Primary publish failure")
            return { id: `rev_${reservations}` }
          },
          async deletePendingReview() {
            pendingDeletions++
            if (failCleanup) throw new Error("Secondary deletePendingReview failure")
            return true
          },
        }
      }
      if (key === "file") {
        if (!fileModuleAvailable) throw new Error("File module not registered")
        return {
          async createFiles() {
            return [{ id: "private-1-review.png" }]
          },
          async deleteFiles() {
            fileDeletions++
            if (failCleanup) throw new Error("Secondary deleteFiles failure")
          },
        }
      }
      if (key === " remoteLink" || key === "remoteLink" || String(key).toLowerCase().includes("link")) {
        return {
          async create(payload) {
            if (failCustomerLink && "customer" in payload) {
              throw new Error("Primary customer link failure")
            }
          },
          async dismiss(payload) {
            if ("customer" in payload) customerDismissals++
            if ("product" in payload) productDismissals++
            if (failCleanup) throw new Error("Secondary dismiss failure")
          },
        }
      }
      throw new Error(`Unexpected token: ${String(key)}`)
    },
  })

  await assert.rejects(
    () =>
      runBoundedReviewCreation(makeContainer(), {
        customer_id: "cus_1",
        product_id: "prod_1",
        rating: 5,
        title: "Umbrella",
        content: "Great",
        images: [pngDataUrl],
      }),
    /File module not registered/
  )
  assert.equal(reservations, 0)

  fileModuleAvailable = true
  await assert.rejects(
    () =>
      runBoundedReviewCreation(makeContainer({ failCustomerLink: true, failCleanup: true }), {
        customer_id: "cus_1",
        product_id: "prod_1",
        rating: 5,
        title: "Umbrella",
        content: "Great",
        images: [pngDataUrl],
      }),
    /Primary customer link failure/
  )
  assert.equal(reservations, 1)
  assert.equal(customerDismissals, 0)
  assert.equal(productDismissals, 1)
  assert.equal(fileDeletions, 1)
  assert.equal(pendingDeletions, 1)

  await assert.rejects(
    () =>
      runBoundedReviewCreation(makeContainer({ failPublish: true, failCleanup: true }), {
        customer_id: "cus_1",
        product_id: "prod_1",
        rating: 1,
        title: "Umbrella",
        content: "Broke",
        images: [pngDataUrl],
      }),
    /Primary publish failure/
  )
  assert.equal(customerDismissals, 1)
  assert.equal(productDismissals, 2)
  assert.equal(fileDeletions, 2)
  assert.equal(pendingDeletions, 2)
})
