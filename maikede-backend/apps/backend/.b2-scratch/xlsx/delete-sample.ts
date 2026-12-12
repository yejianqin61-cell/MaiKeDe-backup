import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows"

/**
 * Deletes only the fictional B2 sample products named in B2_DELETE_HANDLES, so
 * the same workbook can be re-imported from zero. Never used on real data.
 */
export default async function delete_b2_xlsx_sample({
  container,
}: {
  container: MedusaContainer
}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const handles = JSON.parse(process.env.B2_DELETE_HANDLES ?? "[]") as string[]

  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "handle"],
    filters: { handle: handles },
  })
  if (data.length) {
    await deleteProductsWorkflow(container).run({
      input: { ids: data.map((product) => product.id) },
    })
  }
  console.info(
    "B2_DELETED " +
      JSON.stringify({
        requested: handles,
        deleted: data.map((product) => product.handle),
      })
  )
}
