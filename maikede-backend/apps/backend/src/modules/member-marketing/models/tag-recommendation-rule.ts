import { model } from "@medusajs/framework/utils"

const TagRecommendationRule = model.define(
  {
    name: "tag_recommendation_rule",
    tableName: "tag_recommendation_rule",
  },
  {
    id: model.id({ prefix: "trec" }).primaryKey(),
    target_tag: model.text(),
    title_en: model.text(),
    title_zh: model.text(),
    subtitle_en: model.text().nullable(),
    subtitle_zh: model.text().nullable(),
    product_handles: model.json(),
    show_custom_inquiry_cta: model.boolean().default(false),
    priority: model.number().default(0),
    is_active: model.boolean().default(true),
  }
)

export default TagRecommendationRule
