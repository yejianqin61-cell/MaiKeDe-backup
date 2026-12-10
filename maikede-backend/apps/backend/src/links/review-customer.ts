import { defineLink } from "@medusajs/framework/utils"
import CustomerModule from "@medusajs/medusa/customer"
import ReviewModule from "../modules/review"

// A review is written by exactly one customer; a customer has many reviews.
// The link is what makes the review's author the authenticated customer of
// the request, so it cannot be forged from the request body.
export default defineLink(
  {
    linkable: ReviewModule.linkable.review,
    field: "customer_id",
    isList: true,
  },
  CustomerModule.linkable.customer
)
