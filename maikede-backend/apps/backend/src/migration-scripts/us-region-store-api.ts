import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createInventoryLevelsWorkflow,
  createRegionsWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateServiceZonesWorkflow,
} from "@medusajs/medusa/core-flows"

/**
 * Phase A validation fixture (docs/tasks/phase-a/backend-02-store-api-config.md):
 * the seeded Europe region has no USD-priced country to check the Store API
 * cart -> line item -> payment session -> complete flow against, so this adds
 * a "United States" region on top of the warehouse/shipping/payment setup the
 * initial seed already created. Every step checks for existing data first, so
 * re-running db:migrate is a no-op.
 */
const REGION_NAME = "United States"
const COUNTRY_CODE = "us"

export default async function us_region_store_api({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: existingRegions } = await query.graph({
    entity: "region",
    fields: ["id"],
    filters: { name: REGION_NAME },
  })

  let regionId = existingRegions[0]?.id
  if (!regionId) {
    const { result } = await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: REGION_NAME,
            currency_code: "usd",
            countries: [COUNTRY_CODE],
            payment_providers: ["pp_system_default"],
          },
        ],
      },
    })
    regionId = result[0].id
    logger.info(`Created region "${REGION_NAME}".`)
  } else {
    logger.info(`Region "${REGION_NAME}" already exists, skipping creation.`)
  }

  const { data: serviceZones } = await query.graph({
    entity: "service_zone",
    fields: ["id", "geo_zones.country_code"],
    filters: { name: "Europe" },
  })
  const serviceZone = serviceZones[0]
  const hasUsZone = serviceZone?.geo_zones.some((zone) => zone.country_code === COUNTRY_CODE)

  if (serviceZone && !hasUsZone) {
    await updateServiceZonesWorkflow(container).run({
      input: {
        selector: { id: serviceZone.id },
        update: { geo_zones: [{ country_code: COUNTRY_CODE, type: "country" }] },
      },
    })
    logger.info(`Added "${COUNTRY_CODE}" to the "${serviceZone.id}" service zone.`)
  } else {
    logger.info("Service zone already covers the US, skipping.")
  }

  const { data: stockLocations } = await query.graph({
    entity: "stock_location",
    fields: ["id"],
    filters: { name: "European Warehouse" },
  })
  const stockLocation = stockLocations[0]

  const { data: inventoryItems } = await query.graph({
    entity: "inventory_item",
    fields: ["id", "location_levels.location_id"],
  })
  const uncovered = inventoryItems.filter(
    (item) => !item.location_levels?.some((level) => level?.location_id === stockLocation.id)
  )

  if (uncovered.length) {
    await createInventoryLevelsWorkflow(container).run({
      input: {
        inventory_levels: uncovered.map((item) => ({
          location_id: stockLocation.id,
          inventory_item_id: item.id,
          stocked_quantity: 1000000,
        })),
      },
    })
    logger.info(`Stocked ${uncovered.length} inventory item(s) added after the initial seed.`)
  } else {
    logger.info("All inventory items already have a stock level, skipping.")
  }

  const { data: salesChannels } = await query.graph({
    entity: "sales_channel",
    fields: ["id"],
  })

  if (stockLocation?.id && salesChannels.length) {
    for (const channel of salesChannels) {
      try {
        await linkSalesChannelsToStockLocationWorkflow(container).run({
          input: {
            id: stockLocation.id,
            add: [channel.id],
          },
        })
        logger.info(`Linked sales channel ${channel.id} to stock location ${stockLocation.id}.`)
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        logger.info(`Sales channel ${channel.id} link skipped: ${message}`)
      }
    }
  }
}
