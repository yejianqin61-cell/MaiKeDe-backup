import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

const HANDLES = ["maikede-b2-fixture-jacket", "maikede-b2-fixture-overshirt"]

export default async function reset_probe({
  container,
}: {
  container: MedusaContainer
}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const a = await query.graph({
    entity: "product",
    fields: ["id"],
    filters: { handle: HANDLES },
  })
  const b = await query.graph({
    entity: "product",
    fields: ["id", "handle"],
    filters: { handle: HANDLES },
  })
  const c = await query.graph({
    entity: "product",
    fields: ["id", "handle"],
    filters: { handle: HANDLES[0] },
  })
  console.info(
    "B2_RESET_PROBE " +
      JSON.stringify({
        idsOnly: (a.data as unknown[]).length,
        withHandle: (b.data as unknown[]).length,
        single: (c.data as unknown[]).length,
        b2resetEnv: process.env.B2_RESET ?? null,
      })
  )
}
