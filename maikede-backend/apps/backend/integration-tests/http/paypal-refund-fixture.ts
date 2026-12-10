import { randomUUID } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

const origin = "https://api-m.sandbox.paypal.com"
type Amount = { value: string; currency_code: string }
type Order = { amount: Amount; capture: string }
type Refund = { id: string; invoice_id: string; status: string; amount: Amount; links: { rel: string; href: string }[] }

export function installPayPalRefundFixture() {
  const fallback = globalThis.fetch.bind(globalThis)
  const orders = new Map<string, Order>()
  const refunds = new Map<string, Refund>()
  const refundWrites: { capture: string; invoice: string; id: string }[] = []
  const refundReads: string[] = []
  const lostResponses = new Set<string>()
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url)
    if (url.origin !== origin) return fallback(input, init)
    if (url.search || url.hash) throw new Error("Unexpected synthetic PayPal URL modifiers.")
    const method = init?.method ?? "GET"
    if (url.pathname === "/v1/oauth2/token" && method === "POST") {
      return Response.json({ access_token: "isolated-synthetic-access-token", expires_in: 300 })
    }
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined
    if (url.pathname === "/v2/checkout/orders" && method === "POST") {
      const id = `fixture-order-${randomUUID()}`
      orders.set(id, { amount: body.purchase_units[0].amount, capture: `fixture-capture-${randomUUID()}` })
      return Response.json({ id, status: "CREATED" })
    }
    const orderMatch = /^\/v2\/checkout\/orders\/([^/]+)(\/capture)?$/.exec(url.pathname)
    if (orderMatch) {
      const order = orders.get(orderMatch[1])
      if (order && method === "GET" && !orderMatch[2]) {
        return Response.json({ id: orderMatch[1], status: "APPROVED", purchase_units: [{ amount: order.amount }] })
      }
      if (order && method === "POST" && orderMatch[2]) {
        return Response.json({ id: orderMatch[1], status: "COMPLETED", purchase_units: [{ amount: order.amount,
          payments: { captures: [{ id: order.capture, status: "COMPLETED", amount: order.amount }] },
        }] })
      }
    }
    const captureMatch = /^\/v2\/payments\/captures\/([^/]+)\/refund$/.exec(url.pathname)
    if (captureMatch && method === "POST") {
      if (!Array.from(orders.values()).some(({ capture }) => capture === captureMatch[1]) ||
        new Headers(init?.headers).get("prefer") !== "return=representation" || !/^rfi_[a-f0-9]{40}$/.test(body.invoice_id)) {
        throw new Error("Synthetic PayPal received an unexpected refund request.")
      }
      const refund = { id: `fixture-refund-${randomUUID()}`, invoice_id: body.invoice_id, status: "COMPLETED", amount: body.amount,
        links: [{ rel: "up", href: `${origin}/v2/payments/captures/${captureMatch[1]}` }],
      }
      refundWrites.push({ capture: captureMatch[1], invoice: refund.invoice_id, id: refund.id })
      refunds.set(refund.id, refund)
      if (lostResponses.has(refund.invoice_id)) throw new Error("Synthetic response lost after gateway wrote refund.")
      return Response.json(refund)
    }
    const refundMatch = /^\/v2\/payments\/refunds\/([^/]+)$/.exec(url.pathname)
    if (refundMatch && method === "GET") {
      refundReads.push(refundMatch[1])
      const refund = refunds.get(refundMatch[1])
      return refund ? Response.json(refund) : Response.json({}, { status: 404 })
    }
    throw new Error("Synthetic PayPal received an unexpected request.")
  }
  return { refundWrites, refundReads, lostResponses }
}

export async function capturedPayPalPayment(container: MedusaContainer) {
  const orders = container.resolve(Modules.ORDER)
  const payments = container.resolve(Modules.PAYMENT)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const order = await orders.createOrders({ currency_code: "usd" })
  const collection = await payments.createPaymentCollections({ currency_code: "usd", amount: "19.99" })
  await link.create({ [Modules.ORDER]: { order_id: order.id }, [Modules.PAYMENT]: { payment_collection_id: collection.id } })
  const session = await payments.createPaymentSession(collection.id, { provider_id: "pp_paypal_sandbox", currency_code: "usd", amount: "19.99", data: {} })
  const authorization = await payments.authorizePaymentSession(session.id, {})
  if (!authorization?.id) throw new Error("Synthetic PayPal order was not authorized.")
  const payment = await payments.retrievePayment(authorization.id)
  if (!payment.captured_at) throw new Error("Synthetic PayPal payment did not capture.")
  return { ...payment, linked_order_id: order.id }
}
