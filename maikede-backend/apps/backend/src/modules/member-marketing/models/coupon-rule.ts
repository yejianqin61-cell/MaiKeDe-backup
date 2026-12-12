import { model } from "@medusajs/framework/utils"

const CouponRule = model
  .define(
    {
      name: "coupon_rule",
      tableName: "coupon_rule",
    },
    {
      id: model.id({ prefix: "cpn" }).primaryKey(),
      code: model.text(),
      kind: model.enum(["threshold_fixed", "percentage", "new_customer"]),
      currency_code: model.text().nullable(),
      min_subtotal_minor: model.number().default(0),
      value_minor: model.number().default(0),
      percentage_bps: model.number().default(0),
      max_discount_minor: model.number().nullable(),
      total_limit: model.number().default(100),
      redeemed_count: model.number().default(0),
      starts_at: model.dateTime().nullable(),
      ends_at: model.dateTime().nullable(),
      is_active: model.boolean().default(true),
    }
  )
  .indexes([
    {
      name: "IDX_coupon_rule_code_unique",
      on: ["code"],
      unique: true,
      where: null,
    },
  ])

export default CouponRule
