import { createHmac, randomUUID } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import { basename, isAbsolute, join } from "node:path"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createApiKeysWorkflow, createSalesChannelsWorkflow, linkSalesChannelsToApiKeyWorkflow, setAuthAppMetadataWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Migration20261210231530 } from "../../src/modules/review/migrations/Migration20261210231530"
import { REVIEW_MODULE } from "../../src/modules/review"
import type ReviewModuleService from "../../src/modules/review/service"

if (process.env.MAIKEDE_TEST_ISOLATED !== "1" || !/^maikede_test_refund_[a-f0-9]{24}$/.test(process.env.MAIKEDE_TEST_DB_NAME ?? "")) {
  throw new Error("Run the review HTTP suite through the isolated PostgreSQL harness.")
}

const mediaRoot = process.env.MAIKEDE_TEST_MEDIA_ROOT
if (!mediaRoot || !isAbsolute(mediaRoot) || !/^maikede-review-media-[a-f0-9]{24}-[A-Za-z0-9]+$/.test(basename(mediaRoot))) {
  throw new Error("Run review HTTP with its owned isolated media directory.")
}
const fixturePng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XgLkAAAAASUVORK5CYII="

jest.setTimeout(120_000)

async function createCustomer(container: MedusaContainer) {
  const email = `review-${randomUUID()}@example.invalid`
  const password = randomUUID()
  const customer = await container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
  const registered = await container.resolve(Modules.AUTH).register("emailpass", { body: { email, password } })
  if (!registered.success || !registered.authIdentity) throw new Error("Failed to register isolated customer fixture.")
  await setAuthAppMetadataWorkflow(container).run({
    input: { authIdentityId: registered.authIdentity.id, actorType: "customer", value: customer.id },
  })
  return { id: customer.id, email, password }
}

medusaIntegrationTestRunner({
  dbName: process.env.MAIKEDE_TEST_DB_NAME,
  testSuite: ({ api, getContainer }) => {
    describe("product review delivery", () => {
      async function reviewFixture() {
        const container = getContainer()
        const { result: [channel] } = await createSalesChannelsWorkflow(container).run({
          input: { salesChannelsData: [{ name: "Isolated review channel" }] },
        })
        const { result: [key] } = await createApiKeysWorkflow(container).run({
          input: { api_keys: [{ title: "Isolated reviews", type: "publishable", created_by: "" }] },
        })
        await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [channel.id] } })
        const headers = { "x-publishable-api-key": key.token }
        const product = await container.resolve(Modules.PRODUCT).createProducts({
          title: `Isolated review product ${randomUUID()}`, status: ProductStatus.PUBLISHED,
        })
        const differentProduct = await container.resolve(Modules.PRODUCT).createProducts({
          title: `Unrelated review product ${randomUUID()}`, status: ProductStatus.PUBLISHED,
        })
        const buyer = await createCustomer(container)
        const other = await createCustomer(container)
        const order = await container.resolve(Modules.ORDER).createOrders({
          currency_code: "usd", customer_id: buyer.id, sales_channel_id: channel.id,
          items: [{ title: product.title, product_id: product.id, quantity: 1, unit_price: 19 }],
        })
        const login = async (customer: typeof buyer) => {
          const { data } = await api.post("/auth/customer/emailpass", { email: customer.email, password: customer.password })
          expect(typeof data.token).toBe("string")
          return { ...headers, authorization: `Bearer ${data.token}` }
        }
        const buyerHeaders = await login(buyer)
        const otherHeaders = await login(other)
        const path = `/store/products/${product.id}/reviews`
        const body = { product_id: product.id, rating: 2, title: "Fixture rating", content: "Fixture review text", images: [] }
        const submit = (requestHeaders: Record<string, string>, payload: Record<string, unknown> = body) =>
          api.post(path, payload, { headers: requestHeaders, validateStatus: () => true })
        return { headers, buyer, other, buyerHeaders, otherHeaders, product, differentProduct, order, path, body, submit }
      }

      it("lets only the verified buyer publish a review without exposing customer identity", async () => {
        const { headers, buyer, other, buyerHeaders, otherHeaders, product, differentProduct, order, path, body, submit } = await reviewFixture()
        const created = await submit(buyerHeaders)
        expect(created.status).toBe(201)
        expect(typeof created.data.review.id).toBe("string")
        expect((await submit(headers)).status).toBe(401)
        expect((await submit(otherHeaders)).status).toBe(403)
        expect((await submit({ ...otherHeaders, "x-customer-id": buyer.id })).status).toBe(401)
        expect((await submit(otherHeaders, { ...body, customer_id: buyer.id })).status).toBe(400)
        expect((await submit(buyerHeaders, { ...body, product_id: "prod_wrong" })).status).toBe(400)

        const listed = await api.get(path, { headers })
        expect(listed.data).toMatchObject({ count: 1, average_rating: 2, flagged_count: 1 })
        expect(listed.data.reviews).toEqual([expect.objectContaining({
          id: created.data.review.id, product_id: product.id, rating: 2, author_name: "Verified buyer", flagged: true,
        })])
        const unrelated = await api.get(`/store/products/${differentProduct.id}/reviews`, { headers })
        expect(unrelated.data).toMatchObject({ reviews: [], count: 0, average_rating: null, flagged_count: 0 })
        for (const privateValue of [buyer.id, buyer.email, other.id, other.email, order.id]) {
          expect(JSON.stringify(listed.data)).not.toContain(privateValue)
        }
      })

      it("stores a buyer image privately without putting the buyer identity in the public review", async () => {
        const { headers, buyer, buyerHeaders, product, differentProduct, path, body, submit } = await reviewFixture()
        const created = await submit(buyerHeaders, { ...body, images: [`data:image/png;base64,${fixturePng}`] })
        expect(created.status).toBe(201)
        const listed = await api.get(path, { headers })
        expect(listed.data.reviews).toEqual([expect.objectContaining({ id: created.data.review.id, image_count: 1 })])
        expect(JSON.stringify(listed.data).includes(buyer.id)).toBe(false)
        const files = await readdir(join(mediaRoot, "private"))
        expect(files).toEqual([expect.stringMatching(/^private-\d+-review-[a-f0-9-]{36}\.png$/)])
        expect(await readFile(join(mediaRoot, "private", files[0]))).toEqual(Buffer.from(fixturePng, "base64"))
        expect(await readdir(join(mediaRoot, "public"))).toEqual([])

        const id: string = created.data.review.id
        const [review] = listed.data.reviews
        expect(JSON.stringify(review).includes(files[0])).toBe(false)
        expect(review).not.toHaveProperty("image_ids")
        expect(review).not.toHaveProperty("image_token")
        expect(review.media).toEqual([{ index: 0, token: expect.stringMatching(/^rv1\.\d{13}\.[0-9a-f]{64}$/) }])
        const token: string = review.media[0].token
        const media = (productId: string, index = 0) => `/store/products/${productId}/reviews/${id}/media/${index}`
        const read = (url = media(product.id), proof = token) => api.get(url, {
          headers, params: { token: proof }, responseType: "arraybuffer", maxRedirects: 0, validateStatus: () => true,
        })
        const delivered = await read()
        expect(delivered.status).toBe(200)
        expect(delivered.headers["content-type"]).toBe("image/png")
        expect(delivered.headers["cache-control"]).toBe("no-store")
        expect(delivered.headers["x-content-type-options"]).toBe("nosniff")
        expect(delivered.headers.location).toBeUndefined()
        expect(Buffer.from(delivered.data)).toEqual(Buffer.from(fixturePng, "base64"))
        expect((await read(media(differentProduct.id))).status).toBe(404)
        expect((await read(media(product.id, 1))).status).toBe(404)
        expect((await read(undefined, `${token}.extra`)).status).toBe(404)
        const cutoff = Date.now() - 1000
        const expired = createHmac("sha256", process.env.REVIEW_IMAGE_SECRET!)
          .update(JSON.stringify(["review-media/v1", product.id, id, 0, files[0], cutoff])).digest("hex")
        expect((await read(undefined, `rv1.${cutoff}.${expired}`)).status).toBe(404)
        const retired = await api.post(`${path}/images`, { review_id: id }, { headers, validateStatus: () => true })
        expect(retired.status).toBe(410)
        const service = getContainer().resolve<ReviewModuleService>(REVIEW_MODULE)
        await service.updateReviews({ id, images: ["unavailable-replacement.png"] })
        expect((await read()).status).toBe(404)
        await service.updateReviews({ id, status: "pending", images: files })
        expect((await read()).status).toBe(404)
        await service.updateReviews({ id, status: "flagged" })
        const secret = process.env.REVIEW_IMAGE_SECRET
        delete process.env.REVIEW_IMAGE_SECRET
        try {
          expect((await api.get(path, { headers })).data.reviews).toEqual([expect.objectContaining({ id, media: [] })])
          expect((await read()).status).toBe(404)
        } finally {
          if (secret !== undefined) process.env.REVIEW_IMAGE_SECRET = secret
        }
      })

      it("persists exactly one review and one private file when eight image requests race for the same buyer and product", async () => {
        const { headers, buyerHeaders, path, body, submit } = await reviewFixture()
        const beforeFiles = new Set(await readdir(join(mediaRoot, "private")))
        const results = await Promise.all(
          Array.from({ length: 8 }, () =>
            submit(buyerHeaders, { ...body, images: [`data:image/png;base64,${fixturePng}`] })
          )
        )
        expect(results.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409, 409, 409, 409, 409])
        const listed = await api.get(path, { headers })
        expect(listed.data.count).toBe(1)
        expect(listed.data.reviews).toHaveLength(1)
        const afterFiles = (await readdir(join(mediaRoot, "private"))).filter((name) => !beforeFiles.has(name))
        expect(afterFiles).toHaveLength(1)

        const overImages = await submit(buyerHeaders, {
          ...body,
          images: Array.from({ length: 4 }, () => `data:image/png;base64,${fixturePng}`),
        })
        expect(overImages.status).toBe(400)
        const overBytes = await api.post(path, body, {
          headers: { ...buyerHeaders, "content-length": String(22 * 1024 * 1024 + 1024) },
          validateStatus: () => true,
        })
        expect(overBytes.status).toBe(413)
      })

      it("keeps distinct buyers and distinct products independent", async () => {
        const { headers, buyer, other, buyerHeaders, otherHeaders, product, differentProduct, path, body, submit } = await reviewFixture()
        const orders = getContainer().resolve(Modules.ORDER)
        for (const [customer, purchased] of [[other, product], [buyer, differentProduct]] as const) {
          await orders.createOrders({ currency_code: "usd", customer_id: customer.id,
            items: [{ title: purchased.title, product_id: purchased.id, quantity: 1, unit_price: 19 }],
          })
        }
        const secondPath = `/store/products/${differentProduct.id}/reviews`
        const results = await Promise.all([submit(buyerHeaders), submit(otherHeaders), api.post(secondPath,
          { ...body, product_id: differentProduct.id }, { headers: buyerHeaders, validateStatus: () => true })])
        expect(results.map(({ status }) => status)).toEqual([201, 201, 201])
        expect((await api.get(path, { headers })).data.count).toBe(2)
        expect((await api.get(secondPath, { headers })).data.count).toBe(1)
      })

      it("publishes only operator-approved answers and enforces separate admin permissions", async () => {
        const { headers, buyer, buyerHeaders, product, differentProduct } = await reviewFixture()
        const container = getContainer()
        const admin = async () => {
          const email = `question-${randomUUID()}@example.invalid`
          const password = randomUUID()
          const user = await container.resolve(Modules.USER).createUsers({ email })
          const registered = await container.resolve(Modules.AUTH).register("emailpass", { body: { email, password } })
          if (!registered.success || !registered.authIdentity) throw new Error("Failed to register isolated admin fixture.")
          await setAuthAppMetadataWorkflow(container).run({ input: {
            authIdentityId: registered.authIdentity.id, actorType: "user", value: user.id,
          } })
          const { data } = await api.post("/auth/user/emailpass", { email, password })
          return { id: user.id, headers: { authorization: `Bearer ${data.token}` } }
        }
        const writer = await admin()
        const reader = await admin()
        const unauthorized = await admin()
        const readEnv = process.env.QUESTION_MODERATOR_READ_IDS
        const writeEnv = process.env.QUESTION_MODERATOR_WRITE_IDS
        process.env.QUESTION_MODERATOR_READ_IDS = `${reader.id}, ${writer.id}`
        process.env.QUESTION_MODERATOR_WRITE_IDS = writer.id
        try {
          const questionText = "Is the isolated product available?"
          const submitted = await api.post("/store/questions", { product_id: product.id, question: questionText }, { headers: buyerHeaders })
          expect(submitted.status).toBe(201)
          expect(submitted.data.question.status).toBe("pending")
          const guest = await api.post("/store/questions", { product_id: product.id, question: "Does the fixture come in blue?" }, { headers })
          expect(guest.data.question.status).toBe("pending")
          const id = submitted.data.question.id
          const publicList = (productId = product.id) => api.get("/store/questions", { headers, params: { product_id: productId } })
          const queue = (requestHeaders: Record<string, string>) => api.get("/admin/product-questions", {
            headers: requestHeaders, params: { limit: 1 }, validateStatus: () => true,
          })
          const mutate = (requestHeaders: Record<string, string>, body: Record<string, unknown>, questionId = id) => api.post(`/admin/product-questions/${questionId}`, body, {
            headers: requestHeaders, validateStatus: () => true,
          })
          const publish = { action: "publish", answer: "  Available   in the fixture. " }
          expect((await publicList()).data.questions).toEqual([])
          delete process.env.QUESTION_MODERATOR_READ_IDS
          delete process.env.QUESTION_MODERATOR_WRITE_IDS
          expect((await queue(writer.headers)).status).toBe(403)
          expect((await mutate(writer.headers, publish)).status).toBe(403)
          process.env.QUESTION_MODERATOR_READ_IDS = `${reader.id}, ${writer.id}`
          process.env.QUESTION_MODERATOR_WRITE_IDS = writer.id
          expect((await queue(unauthorized.headers)).status).toBe(403)
          expect((await queue(reader.headers)).data).toMatchObject({ count: 2, limit: 1, questions: [expect.objectContaining({ product_id: product.id, status: "pending" })] })
          expect((await mutate({}, publish)).status).toBe(401)
          expect((await mutate(buyerHeaders, publish)).status).toBe(401)
          expect((await mutate(reader.headers, publish)).status).toBe(403)
          expect((await mutate({ ...unauthorized.headers, "x-user-id": writer.id }, publish)).status).toBe(403)
          expect((await mutate(writer.headers, { ...publish, asker_id: buyer.id })).status).toBe(400)
          expect((await mutate(writer.headers, publish)).status).toBe(200)
          const visible = (await publicList()).data.questions
          expect(visible).toEqual([expect.objectContaining({ id, question: questionText, answer: "Available in the fixture." })])
          expect(JSON.stringify(visible)).not.toContain(buyer.id)
          expect(JSON.stringify(visible)).not.toContain(buyer.email)
          expect((await publicList(differentProduct.id)).data.questions).toEqual([])
          expect((await mutate(writer.headers, { action: "hide" })).status).toBe(200)
          expect((await mutate(writer.headers, publish)).status).toBe(409)
          expect((await publicList()).data.questions).toEqual([])

          const guestId = guest.data.question.id
          const answers = ["First competing answer", "Second competing answer"]
          const competing = await Promise.all(answers.map((answer) => mutate(writer.headers, { action: "publish", answer }, guestId)))
          expect(competing.map(({ status }) => status).sort()).toEqual([200, 409])
          expect((await publicList()).data.questions).toEqual([expect.objectContaining({
            id: guestId, answer: answers[competing.findIndex(({ status }) => status === 200)],
          })])
          expect((await mutate(writer.headers, { action: "hide" }, guestId)).status).toBe(200)
          expect((await publicList()).data.questions).toEqual([])
        } finally {
          if (readEnv === undefined) delete process.env.QUESTION_MODERATOR_READ_IDS
          else process.env.QUESTION_MODERATOR_READ_IDS = readEnv
          if (writeEnv === undefined) delete process.env.QUESTION_MODERATOR_WRITE_IDS
          else process.env.QUESTION_MODERATOR_WRITE_IDS = writeEnv
        }
      })

      it.each(["complete", "missing", "duplicate"] as const)("applies the review migration to %s historical ownership", async (fixture) => {
        const database = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
        const schema = `review_fixture_${randomUUID().replace(/-/g, "")}`
        const rollbackFixture = new Error("Roll back isolated migration fixture")
        await expect(database.transaction(async (trx) => {
          await trx.raw("create schema ??", [schema])
          await trx.raw("set local search_path to ??", [schema])
          await trx.raw(`create table review (id text primary key);
            create table review_review_customer_customer (review_id text, customer_id text not null, deleted_at timestamptz);
            create table review_review_product_product (review_id text, product_id text not null, deleted_at timestamptz);`)
          const expected = [{ id: "rev_legacy_1" }, ...(fixture === "duplicate" ? [{ id: "rev_legacy_2" }] : [])]
          await trx("review").insert(expected)
          for (const { id } of expected) {
            await trx("review_review_product_product").insert({ review_id: id, product_id: "prod_original" })
            if (fixture !== "missing") {
              await trx("review_review_customer_customer").insert({ review_id: id, customer_id: "cus_original" })
            }
          }
          const migrate = () => trx.transaction(async (nested) => {
            const migration = new Migration20261210231530(null!, null!)
            await migration.up()
            for (const statement of migration.getQueries()) {
              if (typeof statement !== "string") throw new Error("Expected SQL migration statements")
              await nested.raw(statement)
            }
          })
          if (fixture === "complete") {
            await migrate()
            expect(await trx("review").select("*")).toEqual([{ id: "rev_legacy_1", customer_id: "cus_original", product_id: "prod_original" }])
          } else {
            await expect(migrate()).rejects.toThrow(fixture === "missing" ? /missing or ambiguous/ : /duplicate customer and product/)
            expect(await trx("review").select("*").orderBy("id")).toEqual(expected)
          }
          throw rollbackFixture
        })).rejects.toBe(rollbackFixture)
      })
    })
  },
})
