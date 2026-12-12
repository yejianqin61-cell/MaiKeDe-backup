import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import {
  createInventoryLevelsWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
} from "@medusajs/medusa/core-flows"

const PRODUCT_HANDLE = "maikede-catalog-sample"
const PARENT_CATEGORY = "Workwear"
const CHILD_CATEGORY = "Jackets"
const STOCK_LOCATION = "European Warehouse"
const SAMPLE_SKUS = ["MKD-CAT-M", "MKD-CAT-L"]

export default async function catalog_sample({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: parentCategories } = await query.graph({
    entity: "product_category",
    fields: ["id", "name"],
    filters: { name: PARENT_CATEGORY, parent_category_id: null },
  })
  let parentId = parentCategories[0]?.id

  if (!parentId) {
    const { result } = await createProductCategoriesWorkflow(container).run({
      input: {
        product_categories: [{ name: PARENT_CATEGORY, is_active: true }],
      },
    })
    parentId = result[0]?.id
    logger.info(`Created product category "${PARENT_CATEGORY}".`)
  } else {
    logger.info(`Product category "${PARENT_CATEGORY}" already exists, skipping creation.`)
  }

  if (!parentId) {
    throw new Error(`Could not resolve a real id for product category "${PARENT_CATEGORY}".`)
  }

  const { data: childCategories } = await query.graph({
    entity: "product_category",
    fields: ["id", "name"],
    filters: { name: CHILD_CATEGORY, parent_category_id: parentId },
  })
  let childId = childCategories[0]?.id

  if (!childId) {
    const { result } = await createProductCategoriesWorkflow(container).run({
      input: {
        product_categories: [
          { name: CHILD_CATEGORY, is_active: true, parent_category_id: parentId },
        ],
      },
    })
    childId = result[0]?.id
    logger.info(`Created product category "${CHILD_CATEGORY}".`)
  } else {
    logger.info(`Product category "${CHILD_CATEGORY}" already exists, skipping creation.`)
  }

  if (!childId) {
    throw new Error(`Could not resolve a real id for product category "${CHILD_CATEGORY}" under "${PARENT_CATEGORY}".`)
  }

  const { data: existingProducts } = await query.graph({
    entity: "product",
    fields: ["id"],
    filters: { handle: PRODUCT_HANDLE },
  })

  if (existingProducts.length) {
    logger.info(`Catalog sample product "${PRODUCT_HANDLE}" already exists, skipping creation.`)
  } else {
    const { data: shippingProfiles } = await query.graph({
      entity: "shipping_profile",
      fields: ["id"],
    })
    if (!shippingProfiles[0]?.id) {
      throw new Error("Cannot create catalog sample product: no shipping profile exists.")
    }

    const { data: salesChannels } = await query.graph({
      entity: "sales_channel",
      fields: ["id"],
    })
    if (!salesChannels.length) {
      throw new Error("Cannot create catalog sample product: no sales channel exists.")
    }

    await createProductsWorkflow(container).run({
      input: {
        products: [
          {
            title: "Maikede Catalog Sample Jacket",
            handle: PRODUCT_HANDLE,
            status: ProductStatus.PUBLISHED,
            category_ids: [childId],
            description: "Lightweight sample jacket.",
            metadata: {
              description_en: "Lightweight sample jacket.",
              description_zh: "轻量样品外套。",
              title_en: "Maikede Catalog Sample Jacket",
              title_zh: "麦可得目录样品外套",
            },
            shipping_profile_id: shippingProfiles[0].id,
            sales_channels: salesChannels.map((channel) => ({ id: channel.id })),
            options: [{ title: "Size", values: ["M", "L"] }],
            variants: [
              {
                title: "M",
                sku: "MKD-CAT-M",
                options: { Size: "M" },
                prices: [{ currency_code: "usd", amount: 29.99 }],
              },
              {
                title: "L",
                sku: "MKD-CAT-L",
                options: { Size: "L" },
                prices: [{ currency_code: "usd", amount: 29.99 }],
              },
            ],
          },
        ],
      },
    })
    logger.info(`Created catalog sample product "${PRODUCT_HANDLE}".`)
  }

  const { data: stockLocations } = await query.graph({
    entity: "stock_location",
    fields: ["id"],
    filters: { name: STOCK_LOCATION },
  })
  const stockLocation = stockLocations[0]
  if (!stockLocation?.id) {
    throw new Error(`Cannot stock catalog sample variants: stock location "${STOCK_LOCATION}" does not exist.`)
  }

  const { data: allInventoryItems } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "sku", "location_levels.location_id"],
  })
  const inventoryItems = allInventoryItems.filter((item) =>
    SAMPLE_SKUS.includes(item.sku ?? "")
  )
  const inventorySkus = new Set(inventoryItems.map((item) => item.sku))
  const missingSkus = SAMPLE_SKUS.filter((sku) => !inventorySkus.has(sku))
  if (missingSkus.length) {
    throw new Error(`Cannot stock catalog sample variants: inventory item(s) missing for SKU(s): ${missingSkus.join(", ")}.`)
  }

  const uncovered = inventoryItems.filter(
    (item) => !item.location_levels?.some((level: any) => level?.location_id === stockLocation.id)
  )

  if (uncovered.length) {
    await createInventoryLevelsWorkflow(container).run({
      input: {
        inventory_levels: uncovered.map((item) => ({
          location_id: stockLocation.id,
          inventory_item_id: item.id,
          // ponytail: local fixture stock only; Phase B2 imports real inventory.
          stocked_quantity: 100,
        })),
      },
    })
    logger.info(`Stocked ${uncovered.length} catalog sample inventory item(s) at "${STOCK_LOCATION}".`)
  } else {
    logger.info(`Catalog sample inventory items already have levels at "${STOCK_LOCATION}", skipping.`)
  }
}
