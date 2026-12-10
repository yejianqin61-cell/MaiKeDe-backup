import type { HttpTypes } from "@medusajs/types"

export function getImagesForVariant(
  product: Pick<HttpTypes.StoreProduct, "images" | "variants">,
  selectedVariantId?: string
): HttpTypes.StoreProductImage[] {
  const images = product.images ?? []
  const variant = product.variants?.find((item) => item.id === selectedVariantId)
  if (!selectedVariantId || !variant?.images?.length) {
    return images
  }

  const imageIds = new Set(variant.images.map((image) => image.id))
  return images.filter((image) => imageIds.has(image.id))
}
