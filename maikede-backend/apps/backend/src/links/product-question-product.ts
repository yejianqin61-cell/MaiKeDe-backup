import { defineLink } from "@medusajs/framework/utils"
import ProductModule from "@medusajs/medusa/product"
import ReviewModule from "../modules/review"

// A product question points at exactly one product; a product has many questions.
export default defineLink(
  {
    linkable: ReviewModule.linkable.productQuestion,
    field: "product_id",
    isList: true,
  },
  ProductModule.linkable.product
)
