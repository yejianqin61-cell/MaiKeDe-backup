import { defineLink } from "@medusajs/framework/utils"
import ProductModule from "@medusajs/medusa/product"
import ReviewModule from "../modules/review"

// A review points at exactly one product; a product has many reviews.
export default defineLink(
  {
    linkable: ReviewModule.linkable.review,
    field: "product_id",
    isList: true,
  },
  ProductModule.linkable.product
)
