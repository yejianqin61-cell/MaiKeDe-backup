import { model } from "@medusajs/framework/utils"

const AfterSalesRequest = model
  .define(
    {
      name: "after_sales_request",
      tableName: "after_sales_request",
    },
    {
      id: model.id({ prefix: "asr" }).primaryKey(),
      order_id: model.text(),
      customer_id: model.text(),
      business_key: model.text(),
      kind: model.enum(["refund_only", "return_refund", "exchange_rebook"]),
      reason_code: model.enum([
        "damaged",
        "wrong_item",
        "quality_issue",
        "size_mismatch",
        "other",
      ]),
      reason_note: model.text().nullable(),
      items: model.json(),
      requested_amount_minor: model.text(),
      currency_code: model.enum(["usd", "eur"]),
      status: model
        .enum(["requested", "approved", "received_restocked", "completed", "rejected"])
        .default("requested"),
      restocked_at: model.dateTime().nullable(),
      refund_intent_id: model.text().nullable(),
      replacement_order_id: model.text().nullable(),
      operator_note: model.text().nullable(),
    }
  )
  .indexes([
    {
      name: "IDX_after_sales_order_business_key_unique",
      on: ["order_id", "business_key"],
      unique: true,
      where: null,
    },
    {
      name: "IDX_after_sales_order_id",
      on: ["order_id"],
      unique: false,
      where: null,
    },
  ])

export default AfterSalesRequest
