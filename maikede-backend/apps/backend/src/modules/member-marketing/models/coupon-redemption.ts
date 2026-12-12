import { model } from "@medusajs/framework/utils"

const CouponRedemption = model
  .define(
    {
      name: "coupon_redemption",
      tableName: "coupon_redemption",
    },
    {
      id: model.id({ prefix: "cprd" }).primaryKey(),
      coupon_id: model.text(),
      coupon_code: model.text(),
      customer_id: model.text(),
      business_key: model.text(),
      order_reference: model.text().nullable(),
      subtotal_minor: model.number(),
      discount_minor: model.number(),
      currency_code: model.text(),
      line_allocations: model.json(),
    }
  )
  .indexes([
    {
      name: "IDX_coupon_redemption_coupon_customer_unique",
      on: ["coupon_id", "customer_id"],
      unique: true,
      where: null,
    },
    {
      name: "IDX_coupon_redemption_customer_bkey_unique",
      on: ["customer_id", "business_key"],
      unique: true,
      where: null,
    },
  ])

export default CouponRedemption
