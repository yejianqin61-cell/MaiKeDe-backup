import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { deriveCustomerTags } from "../lib/customer-tags"

export default async function customerProfileTagsSubscriber({
  event,
  container,
}: SubscriberArgs<{ id?: string }>) {
  const customerId = event?.data?.id
  if (typeof customerId !== "string" || !/^cus_[A-Za-z0-9_-]{1,128}$/.test(customerId)) {
    return
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const customerService = container.resolve(Modules.CUSTOMER)

  const { data } = await query.graph({
    entity: "customer",
    fields: ["id", "metadata"],
    filters: { id: customerId },
  })
  const customer = Array.isArray(data) ? data[0] : undefined
  if (!customer || customer.id !== customerId) return

  const meta: Record<string, unknown> = {}
  if (customer.metadata && typeof customer.metadata === "object" && !Array.isArray(customer.metadata)) {
    for (const [k, v] of Object.entries(customer.metadata as Record<string, unknown>)) {
      if (k !== "__proto__" && k !== "constructor" && k !== "prototype") {
        meta[k] = v
      }
    }
  }
  const currentTags = Array.isArray(meta.customer_tags) ? meta.customer_tags : []
  const nextTags = deriveCustomerTags({
    existingTags: currentTags,
    metadata: meta,
  })

  if (JSON.stringify(currentTags) !== JSON.stringify(nextTags)) {
    await customerService.updateCustomers(customerId, {
      metadata: {
        ...meta,
        customer_tags: nextTags,
      },
    })
  }
}

export const config: SubscriberConfig = {
  event: ["customer.created", "customer.updated"],
}
