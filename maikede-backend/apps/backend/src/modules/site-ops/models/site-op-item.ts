import { model } from "@medusajs/framework/utils"

const SiteOpItem = model.define(
  {
    name: "site_op_item",
    tableName: "site_op_item",
  },
  {
    id: model.id({ prefix: "sops" }).primaryKey(),
    type: model.enum(["banner", "category_rec", "topic"]),
    title_en: model.text().nullable(),
    title_zh: model.text().nullable(),
    subtitle_en: model.text().nullable(),
    subtitle_zh: model.text().nullable(),
    image_url: model.text().nullable(),
    link_url: model.text().nullable(),
    category_handle: model.text().nullable(),
    start_at: model.dateTime().nullable(),
    end_at: model.dateTime().nullable(),
    is_active: model.boolean().default(true),
    sort_order: model.number().default(0),
  }
)

export default SiteOpItem
