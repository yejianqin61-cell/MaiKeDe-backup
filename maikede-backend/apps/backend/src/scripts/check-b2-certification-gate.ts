/**
 * Phase B2 / R-6 runnable check: "required certification" publication gate.
 *
 * Run from `maikede-backend/apps/backend` against the LOCAL development DB:
 *   npx medusa exec ./src/scripts/check-b2-certification-gate.ts
 *
 * Strictly self-contained: it creates its own two-level category
 * `B2 Certification Samples > Outerwear`, uses fictitious `maikede-b2r6-*`
 * products created through the native workflows (so the gate hook really runs),
 * and deletes all of it again in `finally`. It only ever changes
 * `metadata.required_certifications` on the category it created itself, and
 * restores that too. No Phase A/B1 product, category or file is touched.
 *
 * Exit codes: 0 every expectation held, 1 a check failed (the failures are
 * listed), 2 environment missing (no sales channel / shipping profile).
 */
import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createProductsWorkflow,
  deleteProductsWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"
import type { CategoryLike, ProductLike } from "../lib/certification-gate"

type Expectation = {
  label: string
  ok: boolean
  expected: string
  actual: string
}

type ProductService = {
  createProductCategories: (
    input: Record<string, unknown>
  ) => Promise<{ id: string } | { id: string }[]>
  updateProductCategories: (
    id: string,
    data: Record<string, unknown>
  ) => Promise<unknown>
  deleteProductCategories: (id: string) => Promise<void>
}

const firstOne = (value: { id: string } | { id: string }[]): { id: string } =>
  Array.isArray(value) ? value[0] : value

const ROOT_NAME = "B2 Certification Samples"
const CHILD_NAME = "Outerwear"
const HANDLE_PREFIX = "maikede-b2r6-"

const results: Expectation[] = []
const record = (label: string, ok: boolean, expected: string, actual: string) => {
  results.push({ label, ok, expected, actual })
  console.info(
    `R6 ${ok ? "PASS" : "FAIL"} ${label}\n   expected: ${expected}\n   actual:   ${actual}`
  )
}

const statusOf = (product: { status?: string | null } | undefined): string =>
  String(product?.status ?? "(missing)")

const errorText = (error: unknown): string => {
  const typed = error as { message?: string; cause?: { message?: string } }
  const parts = [typed?.message ?? String(error)]
  if (typed?.cause?.message) {
    parts.push(typed.cause.message)
  }
  return parts.join(" | ")
}

const isCertificationBlock = (error: unknown): boolean => {
  const text = errorText(error)
  const type = String((error as { type?: string })?.type ?? "")
  return text.includes("[publication-blocked]") && /invalid_data/i.test(type)
}

export default async function check_b2_certification_gate({
  container,
}: {
  container: MedusaContainer
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const productService = container.resolve(Modules.PRODUCT) as unknown as ProductService

  const { data: salesChannels } = await query.graph({
    entity: "sales_channel",
    fields: ["id"],
  })
  const { data: shippingProfiles } = await query.graph({
    entity: "shipping_profile",
    fields: ["id"],
  })
  if (!salesChannels.length || !shippingProfiles.length) {
    console.error("R6 ENV missing sales channel or shipping profile")
    process.exit(2)
  }
  const salesChannelsInput = (salesChannels as { id: string }[]).map((channel) => ({
    id: channel.id,
  }))
  const shippingProfileId = (shippingProfiles[0] as { id: string }).id

  const loadCategories = async (): Promise<CategoryLike[]> => {
    const { data } = await query.graph({
      entity: "product_category",
      fields: ["id", "name", "parent_category_id", "metadata"],
    })
    return data as CategoryLike[]
  }

  const categoriesAtStart = await loadCategories()
  const existingRoot = categoriesAtStart.find((category) => category.name === ROOT_NAME)
  const existingChild = categoriesAtStart.find(
    (category) => category.name === CHILD_NAME
  )
  const rootMetadataAtStart = { ...(existingRoot?.metadata ?? {}) }
  const childMetadataAtStart = { ...(existingChild?.metadata ?? {}) }

  let createdCategories = false
  let rootId = existingRoot?.id
  let childId = existingChild?.id
  if (!rootId) {
    rootId = firstOne(
      await productService.createProductCategories({
        name: ROOT_NAME,
        is_active: true,
        is_internal: false,
        rank: 0,
        metadata: {},
      })
    ).id
    createdCategories = true
  }
  if (!childId) {
    childId = firstOne(
      await productService.createProductCategories({
        name: CHILD_NAME,
        parent_category_id: rootId,
        is_active: true,
        is_internal: false,
        rank: 0,
        metadata: {},
      })
    ).id
    createdCategories = true
  }
  const sampleRootId = rootId as string
  const sampleChildId = childId as string

  const setChildMetadata = async (metadata: Record<string, unknown>) => {
    await productService.updateProductCategories(sampleChildId, { metadata })
  }
  const setRootMetadata = async (metadata: Record<string, unknown>) => {
    await productService.updateProductCategories(sampleRootId, { metadata })
  }
  const requireCertificationOnChild = async (required: unknown) => {
    const metadata: Record<string, unknown> = { ...childMetadataAtStart }
    if (required !== undefined) {
      metadata.required_certifications = required
    }
    await setChildMetadata(metadata)
  }

  const buildProduct = (
    suffix: string,
    overrides: { status?: ProductStatus; metadata?: Record<string, unknown> } = {}
  ) => ({
    title: `B2 R6 sample ${suffix}`,
    handle: `${HANDLE_PREFIX}${suffix}`,
    status: overrides.status ?? ProductStatus.DRAFT,
    categories: [{ id: sampleChildId }],
    options: [{ title: "Size", values: ["M", "L"] }],
    variants: ["M", "L"].map((size) => ({
      title: `B2 R6 sample ${suffix} ${size}`,
      sku: `MKD-B2R6-${suffix.toUpperCase()}-${size}`,
      options: { Size: size },
      prices: [{ amount: 100, currency_code: "usd" }],
      manage_inventory: false,
    })),
    sales_channels: salesChannelsInput,
    shipping_profile_id: shippingProfileId,
    metadata: overrides.metadata ?? {},
  })

  const createProduct = async (suffix: string, overrides: Parameters<typeof buildProduct>[1] = {}) => {
    await createProductsWorkflow(container).run({
      input: { products: [buildProduct(suffix, overrides)] },
    })
  }

  const readProduct = async (suffix: string) => {
    const { data } = await query.graph({
      entity: "product",
      fields: [
        "id",
        "handle",
        "status",
        "metadata",
        "categories.id",
        "categories.name",
        "categories.metadata",
        "categories.parent_category_id",
      ],
      filters: { handle: `${HANDLE_PREFIX}${suffix}` },
    })
    return data[0] as (ProductLike & { categories?: CategoryLike[] | null }) | undefined
  }

  const setStatus = async (id: string | undefined, status: ProductStatus) =>
    updateProductsWorkflow(container).run({
      input: { products: [{ id, status }] },
    })

  const expectBlocked = async (
    label: string,
    run: () => Promise<unknown>
  ): Promise<{ error: unknown; blocked: boolean }> => {
    let error: unknown = null
    try {
      await run()
    } catch (caught) {
      error = caught
    }
    const blocked = error !== null && isCertificationBlock(error)
    record(
      label,
      blocked,
      "MedusaError invalid_data containing [publication-blocked]",
      error
        ? `${(error as { type?: string }).type ?? "unknown type"}: ${errorText(error).slice(0, 240)}`
        : "no error thrown"
    )
    return { error, blocked }
  }

  try {
    console.info(
      `R6 sample category "${ROOT_NAME} > ${CHILD_NAME}" (${sampleRootId} / ${sampleChildId}); created in this run: ${createdCategories}`
    )

    // ---- A: draft in a category that requires certification is allowed ----
    await requireCertificationOnChild([{ type: "OEKO-TEX", require_file: false }])
    await createProduct("a-draft")
    const a = await readProduct("a-draft")
    record(
      "A draft product in a certification-requiring category can be created",
      statusOf(a) === "draft",
      "status=draft",
      `status=${statusOf(a)}`
    )

    // ---- B: publishing it without certification is blocked, nothing persists ----
    const b = await expectBlocked("B publish without certification is rejected", () =>
      setStatus(a?.id, ProductStatus.PUBLISHED)
    )
    const aAfter = await readProduct("a-draft")
    record(
      "B2 the rejected publish leaves the product in draft",
      statusOf(aAfter) === "draft",
      "status=draft",
      `status=${statusOf(aAfter)}`
    )
    record(
      "B3 the error is understandable in the admin: path, certification and missing fields",
      errorText(b.error).includes(`${ROOT_NAME} > ${CHILD_NAME}`) &&
        errorText(b.error).includes("OEKO-TEX") &&
        errorText(b.error).includes("certification_number") &&
        errorText(b.error).includes("Publication blocked"),
      `message contains "${ROOT_NAME} > ${CHILD_NAME}", OEKO-TEX, certification_number and the English line`,
      errorText(b.error).slice(0, 320)
    )

    // ---- C: a certificate number without the certification type is still blocked ----
    await updateProductsWorkflow(container).run({
      input: {
        products: [
          {
            id: a?.id,
            metadata: {
              ...(a?.metadata ?? {}),
              certification_number: "B2R6-2026-001",
            },
          },
        ],
      },
    })
    const c = await expectBlocked(
      "C a certificate number without the certification type is still rejected",
      () => setStatus(a?.id, ProductStatus.PUBLISHED)
    )
    record(
      "C2 the rejection names certification_type",
      errorText(c.error).includes("certification_type"),
      "message mentions certification_type",
      errorText(c.error).slice(0, 240)
    )

    // ---- D: complete certification publishes (type match ignores case/spacing) ----
    await updateProductsWorkflow(container).run({
      input: {
        products: [
          {
            id: a?.id,
            metadata: {
              ...(a?.metadata ?? {}),
              certification_type: "oeKo_tex",
              certification_number: "B2R6-2026-001",
              certification_valid_until: "2027-12-31",
            },
            status: ProductStatus.PUBLISHED,
          },
        ],
      },
    })
    const d = await readProduct("a-draft")
    record(
      "D a fully certified product publishes (matching ignores case and separators)",
      statusOf(d) === "published",
      "status=published",
      `status=${statusOf(d)}`
    )

    // ---- E: a rule on the parent category also covers child products ----
    await requireCertificationOnChild(undefined)
    await setRootMetadata({
      ...rootMetadataAtStart,
      required_certifications: ["OEKO-TEX"],
    })
    await createProduct("e-parent-rule")
    const e = await readProduct("e-parent-rule")
    const eBlocked = await expectBlocked(
      "E1 a rule configured on the parent category blocks the child product",
      () => setStatus(e?.id, ProductStatus.PUBLISHED)
    )
    record(
      "E2 the message names the category that carries the rule",
      errorText(eBlocked.error).includes(ROOT_NAME) &&
        errorText(eBlocked.error).includes("OEKO-TEX"),
      `message names "${ROOT_NAME}" and OEKO-TEX`,
      errorText(eBlocked.error).slice(0, 240)
    )
    await updateProductsWorkflow(container).run({
      input: {
        products: [
          {
            id: e?.id,
            metadata: {
              certification_type: "OEKO-TEX",
              certification_number: "B2R6-PARENT-001",
            },
            status: ProductStatus.PUBLISHED,
          },
        ],
      },
    })
    const eAfter = await readProduct("e-parent-rule")
    record(
      "E3 the same product publishes once the parent rule is satisfied",
      statusOf(eAfter) === "published",
      "status=published",
      `status=${statusOf(eAfter)}`
    )
    await setRootMetadata(rootMetadataAtStart)

    // ---- F: create entry point (Admin create, native import create chunk) ----
    await requireCertificationOnChild([{ type: "OEKO-TEX", require_file: false }])
    const f = await expectBlocked(
      "F creating an already-published product is rejected by the same rule",
      () => createProduct("f-create", { status: ProductStatus.PUBLISHED })
    )
    const fRow = await readProduct("f-create")
    record(
      "F2 the rejected create writes no product row",
      fRow === undefined,
      "no product with the handle",
      fRow ? `row exists (status=${statusOf(fRow)})` : "no product with the handle"
    )
    record(
      "F3 the create rejection carries the same explainable message",
      errorText(f.error).includes("[publication-blocked]"),
      "[publication-blocked] in the error",
      errorText(f.error).slice(0, 240)
    )

    // ---- G: control run with the rule removed (proves the rule is the blocker) ----
    await requireCertificationOnChild(undefined)
    await createProduct("g-rule-off")
    const g = await readProduct("g-rule-off")
    let gError: unknown = null
    try {
      await setStatus(g?.id, ProductStatus.PUBLISHED)
    } catch (error) {
      gError = error
    }
    const gAfter = await readProduct("g-rule-off")
    record(
      "G control: with no rule configured the same product publishes",
      gError === null && statusOf(gAfter) === "published",
      "status=published, no error",
      `status=${statusOf(gAfter)}, error=${gError ? errorText(gError) : "none"}`
    )

    // ---- H: a rule that also requires the certificate file ----
    await requireCertificationOnChild([{ type: "OEKO-TEX", require_file: true }])
    await createProduct("h-needs-file", {
      metadata: {
        certification_type: "OEKO-TEX",
        certification_number: "B2R6-FILE-001",
      },
    })
    const h = await readProduct("h-needs-file")
    const hBlocked = await expectBlocked(
      "H a rule that also requires the certificate file blocks the upload-less product",
      () => setStatus(h?.id, ProductStatus.PUBLISHED)
    )
    record(
      "H2 the rejection names certification_file_url",
      errorText(hBlocked.error).includes("certification_file_url"),
      "message mentions certification_file_url",
      errorText(hBlocked.error).slice(0, 240)
    )
    await updateProductsWorkflow(container).run({
      input: {
        products: [
          {
            id: h?.id,
            metadata: {
              ...(h?.metadata ?? {}),
              certification_file_url: "https://example.com/b2r6/oeko-tex.pdf",
            },
            status: ProductStatus.PUBLISHED,
          },
        ],
      },
    })
    const hAfter = await readProduct("h-needs-file")
    record(
      "H3 with the file URL added the product publishes",
      statusOf(hAfter) === "published",
      "status=published",
      `status=${statusOf(hAfter)}`
    )
  } finally {
    await requireCertificationOnChild(undefined).catch(() => void 0)
    await setRootMetadata(rootMetadataAtStart).catch(() => void 0)

    const { data: sampleProducts } = await query.graph({
      entity: "product",
      fields: ["id", "handle"],
    })
    const ids = (sampleProducts as { id: string; handle: string }[])
      .filter((product) => product.handle?.startsWith(HANDLE_PREFIX))
      .map((product) => product.id)
    if (ids.length) {
      await deleteProductsWorkflow(container).run({ input: { ids } })
    }
    if (createdCategories) {
      await productService.deleteProductCategories(sampleChildId)
      await productService.deleteProductCategories(sampleRootId)
    }
    console.info(
      `R6 cleanup: removed ${ids.length} sample products${createdCategories ? " and the sample category tree" : " (sample categories were reused)"}`
    )
  }

  const failures = results.filter((result) => !result.ok)
  const summary = {
    total: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    failures,
  }
  console.info("R6_SUMMARY " + JSON.stringify(summary))
  logger.info(`R6 summary: ${JSON.stringify(summary)}`)
  if (failures.length) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `R6 certification gate check failed: ${failures
        .map((failure) => failure.label)
        .join("; ")}`
    )
  }
}
