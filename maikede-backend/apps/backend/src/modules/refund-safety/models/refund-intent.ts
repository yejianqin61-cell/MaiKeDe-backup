import { model } from "@medusajs/framework/utils"

const RefundIntent = model.define("refund_intent", {
  id: model.id({ prefix: "rfi" }).primaryKey(),
  payment_id: model.text(),
  business_key: model.text(),
  capture_id: model.text(),
  amount_minor: model.text(),
  currency_code: model.enum(["usd", "eur"]),
  environment: model.enum(["sandbox", "live"]),
  status: model.enum(["prepared", "dispatching", "unknown", "succeeded", "cancelled"]).default("prepared"),
  attempt_id: model.text().nullable(),
  dispatch_expires_at: model.dateTime().nullable(),
  external_refund_id: model.text().nullable(),
  note: model.text().nullable(),
  created_by: model.text().nullable(),
}).indexes([
  { on: ["payment_id", "business_key"], unique: true, where: null },
  { on: ["external_refund_id"], unique: true, where: null },
  { on: ["payment_id", "created_at"] },
]).checks([
  { name: "refund_intent_amount_minor_format", expression: "amount_minor ~ '^[1-9][0-9]{0,17}$'" },
])

export default RefundIntent
