import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { estimateShippingAndTax } from "../../../../lib/shipping-tax-quote"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  const result = estimateShippingAndTax(req.body)
  if (!result.deliverable) {
    const status = result.reason === "undeliverable_region" ? 422 : 400
    res.status(status).json(result)
    return
  }
  res.status(200).json(result)
}
