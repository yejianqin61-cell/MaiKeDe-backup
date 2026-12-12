import { HttpTypes } from "@medusajs/types"
import { Heading, Text } from "@medusajs/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getLocale } from "@lib/data/locale-actions"
import { dictionary, resolveLocale } from "@lib/i18n/dictionary"
import { localizedProductDescription, localizedProductTitle } from "@lib/util/bilingual"

type ProductInfoProps = {
  product: HttpTypes.StoreProduct
}

const ProductInfo = async ({ product }: ProductInfoProps) => {
  const locale = resolveLocale(await getLocale())
  const t = dictionary[locale]
  const displayTitle = localizedProductTitle(product, locale)
  const displayDescription = localizedProductDescription(product, locale)

  return (
    <div id="product-info">
      <div className="flex flex-col gap-y-4 lg:max-w-[500px] mx-auto">
        {product.collection && (
          <LocalizedClientLink
            href={`/collections/${product.collection.handle}`}
            className="text-medium text-ui-fg-muted hover:text-ui-fg-subtle"
          >
            {product.collection.title}
          </LocalizedClientLink>
        )}
        <Text
          className="text-small-regular text-ui-fg-muted uppercase"
          data-testid="product-detail-caption"
        >
          {t.productDetailCaption}
        </Text>
        <Heading
          level="h2"
          className="text-3xl leading-10 text-ui-fg-base"
          data-testid="product-title"
        >
          {displayTitle}
        </Heading>

        <Text
          className="text-medium text-ui-fg-subtle whitespace-pre-line"
          data-testid="product-description"
        >
          {displayDescription}
        </Text>
      </div>
    </div>
  )
}

export default ProductInfo
