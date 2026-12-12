import { Metadata } from "next"

import FeaturedProducts from "@modules/home/components/featured-products"
import Hero from "@modules/home/components/hero"
import SiteOpsShowcase from "@modules/home/components/site-ops-showcase"
import ProductPreview from "@modules/products/components/product-preview"
import { listCollections } from "@lib/data/collections"
import { listProducts } from "@lib/data/products"
import { getRegion } from "@lib/data/regions"
import { getLocale } from "@lib/data/locale-actions"
import { listSiteOps } from "@lib/data/site-ops"
import { dictionary, resolveLocale } from "@lib/i18n/dictionary"

export const metadata: Metadata = {
  title: "Medusa Next.js Starter Template",
  description:
    "A performant frontend ecommerce starter template with Next.js 15 and Medusa.",
}

export default async function Home(props: {
  params: Promise<{ countryCode: string }>
}) {
  const params = await props.params

  const { countryCode } = params

  const region = await getRegion(countryCode)

  if (!region) {
    return null
  }

  const [rawLocale, { collections }, { site_ops }] = await Promise.all([
    getLocale(),
    listCollections({ fields: "id, handle, title" }),
    listSiteOps(),
  ])
  const locale = resolveLocale(rawLocale)
  const t = dictionary[locale]

  if (!collections?.length) {
    const {
      response: { products },
    } = await listProducts({
      regionId: region.id,
      queryParams: { fields: "*variants.calculated_price,+metadata" },
    })

    if (!products.length) {
      return (
        <>
          <SiteOpsShowcase items={site_ops} locale={locale} />
          <Hero />
        </>
      )
    }

    return (
      <>
        <SiteOpsShowcase items={site_ops} locale={locale} />
        <Hero />
        <div className="content-container py-12 small:py-24">
          <h2
            className="txt-xlarge mb-8"
            data-testid="all-products-heading"
          >
            {t.allProductsHeading}
          </h2>
          <ul className="grid grid-cols-2 small:grid-cols-3 gap-x-6 gap-y-24 small:gap-y-36">
            {products.map((product) => (
              <li key={product.id}>
                <ProductPreview product={product} region={region} isFeatured />
              </li>
            ))}
          </ul>
        </div>
      </>
    )
  }

  return (
    <>
      <SiteOpsShowcase items={site_ops} locale={locale} />
      <Hero />
      <div className="py-12">
        <ul className="flex flex-col gap-x-6">
          <FeaturedProducts collections={collections} region={region} />
        </ul>
      </div>
    </>
  )
}
