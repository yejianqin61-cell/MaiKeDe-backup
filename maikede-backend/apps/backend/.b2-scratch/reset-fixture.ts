import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows"

const HANDLES = ["maikede-b2-fixture-jacket", "maikede-b2-fixture-overshirt"]

export default async function reset_fixture({
  container,
}: {
  container: MedusaContainer
}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: existing } = await query.graph({
    entity: "product",
    fields: ["id", "handle"],
    filters: { handle: HANDLES },
  })
  const ids = (existing as { id: string }[]).map((p) => p.id)
  console.info(`B2_RESET found=${ids.length} ids=${JSON.stringify(ids)}`)
  if (ids.length) {
    await deleteProductsWorkflow(container).run({ input: { ids } })
  }
  const { data: after } = await query.graph({
    entity: "product",
    fields: ["id"],
    filters: { handle: HANDLES },
  })
  console.info(`B2_RESET remaining=${(after as unknown[]).length}`)
}
