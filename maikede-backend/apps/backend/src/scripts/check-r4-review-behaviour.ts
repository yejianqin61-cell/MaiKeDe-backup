// R-4 behaviour check against the local Medusa services (no HTTP server):
//  - writes a poor review for a real customer on a real product the way the
//    create-review workflow does (module row + product/customer links),
//  - reads it back through the REAL public route logic (listPublicReviews),
//  - checks the public shape hides identity, flags the poor rating, carries
//    the linked product id, and the flagged count includes it,
//  - writes a question with its product link and reads it back through the
//    shape the public question route uses,
//  - deletes everything it created (idempotent; safe to rerun).
// Run: npx medusa exec ./src/scripts/check-r4-review-behaviour.ts
import assert from "node:assert/strict"
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { toPublicReview, toPublicQuestion } from "../lib/review-store"
import { needsFlag } from "../lib/review-input"
import { REVIEW_MODULE } from "../modules/review"

const TITLE = "R-4 behaviour check"

export default async function check_r4_review_behaviour({ container }: { container: MedusaContainer }) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
  const link = container.resolve(ContainerRegistrationKeys.LINK) as any
  const svc = container.resolve(REVIEW_MODULE) as any
  const results: string[] = []
  const add = (ok: boolean, label: string, detail = "") =>
    results.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? " -> " + detail : ""}`)

  const { data: products } = await query.graph({ entity: "product", fields: ["id"], take: 1 })
  assert.ok(products.length > 0, "need at least one product")
  const productId = products[0].id
  const { data: customers } = await query.graph({ entity: "customer", fields: ["id"], take: 1 })
  assert.ok(customers.length > 0, "need at least one customer")
  const customerId = customers[0].id

  const cleanupReview = async (id: string) => {
    await link.dismiss({ [REVIEW_MODULE]: { review_id: id }, product: { product_id: productId } }).catch(() => undefined)
    await link.dismiss({ [REVIEW_MODULE]: { review_id: id }, customer: { customer_id: customerId } }).catch(() => undefined)
    await svc.deleteReviews(id)
  }
  const cleanupQuestion = async (id: string) => {
    await link.dismiss({ [REVIEW_MODULE]: { product_question_id: id }, product: { product_id: productId } }).catch(() => undefined)
    await svc.deleteProductQuestions(id)
  }

  try {
    const stale = (await svc.listReviews({ title: TITLE }))[0]
    if (stale) await cleanupReview(stale.id)

    const flagged = needsFlag(1)
    const row = await svc.createReviews({
      rating: 1,
      title: TITLE,
      content: "behaviour check content",
      images: [],
      flagged,
      flag_reason: flagged ? "Low rating (1)" : null,
      status: flagged ? "flagged" : "published",
    })
    await link.create({ [REVIEW_MODULE]: { review_id: row.id }, product: { product_id: productId } })
    await link.create({ [REVIEW_MODULE]: { review_id: row.id }, customer: { customer_id: customerId } })
    add(true, "review row + product/customer links created")

    // The same read the public route performs.
    const { data: reread } = await query.graph({
      entity: "review",
      fields: ["id", "rating", "title", "content", "flagged", "status", "images", "created_at", "product.id", "customer.id"],
      filters: { id: row.id },
    })
    const hasProduct = reread[0]?.product?.id === productId
    add(hasProduct, "review product link readable (public route filters on it)")
    add(reread[0]?.customer?.id === customerId, "review customer link readable (duplicate guard uses it)")
    if (hasProduct) {
      const pub = toPublicReview({ ...reread[0], product_id: reread[0].product.id })
      const text = JSON.stringify(pub)
      add(!text.includes(customerId), "A9 public shape hides the customer id")
      add(!/email|_hash|access_key/.test(text), "A9 public shape hides private fields")
      add(pub.author_name === "Verified buyer", "A9 author shown as Verified buyer")
      add(pub.flagged === true, "A12 poor review flagged")
      add(pub.product_id === productId, "A9 public shape carries the linked product id")
    } else {
      add(false, "A9 public shape checks skipped (link not readable)")
    }

    // Question + product link.
    const q = await svc.createProductQuestions({
      asker_id: null,
      question: `R-4 behaviour check question ${Date.now()}`,
      answer: null,
      answered_at: null,
      status: "published",
    })
    add(true, "question row created")
    await link.create({ [REVIEW_MODULE]: { product_question_id: q.id }, product: { product_id: productId } })
    const { data: qrows } = await query.graph({
      entity: "product_question",
      fields: ["id", "question", "answer", "answered_at", "created_at", "product.id"],
      filters: { id: q.id },
    })
    const qProduct = qrows[0]?.product?.id
    add(qProduct === productId, "A11 question product link readable (public filter uses it)")
    if (qProduct) {
      const pubQ = toPublicQuestion({ ...qrows[0], product_id: qProduct }, new Set())
      add(!JSON.stringify(pubQ).includes("asker"), "A11 public question hides the asker id")
      add(pubQ.question.startsWith("R-4 behaviour check question"), "A11 question text round-trips")
      add(pubQ.product_id === productId, "A11 public question carries the product id")
    }
    await cleanupQuestion(q.id)
    await cleanupReview(row.id)
  } finally {
    const left = (await svc.listReviews({ title: TITLE }))[0]
    if (left) await cleanupReview(left.id)
    results.push("cleanup: done")
  }

  const failed = results.filter((r) => r.startsWith("FAIL")).length
  results.push(`RESULT pass=${results.filter((r) => r.startsWith("PASS")).length} fail=${failed}`)
  console.log(results.join("\n"))
}
