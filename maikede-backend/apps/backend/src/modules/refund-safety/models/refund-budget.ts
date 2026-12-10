import { model } from "@medusajs/framework/utils"

const RefundBudget = model.define("refund_budget", {
  id: model.id({ prefix: "rfb" }).primaryKey(),
  payment_id: model.text(),
  capture_id: model.text(),
  currency_code: model.enum(["usd", "eur"]),
  environment: model.enum(["sandbox", "live"]),
  captured_minor: model.text(),
  settled_minor: model.text().default("0"),
  active_intent_id: model.text().nullable(),
}).indexes([
  { on: ["payment_id"], unique: true, where: null },
  { on: ["environment", "capture_id"], unique: true, where: null },
]).checks([
  { name: "refund_budget_captured_minor_format", expression: "captured_minor ~ '^[1-9][0-9]{0,17}$'" },
  { name: "refund_budget_settled_minor_format", expression: "settled_minor ~ '^(0|[1-9][0-9]{0,17})$'" },
  { name: "refund_budget_settled_within_capture", expression: "settled_minor::numeric <= captured_minor::numeric" },
])

export default RefundBudget
