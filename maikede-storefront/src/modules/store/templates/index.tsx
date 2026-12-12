import { Suspense } from "react"
import { getLocale } from "@lib/data/locale-actions"
import { dictionary, resolveLocale } from "@lib/i18n/dictionary"
import { normalizeSearchQuery, normalizeStorePageNumber } from "@lib/util/bilingual"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import SkeletonProductGrid from "@modules/skeletons/templates/skeleton-product-grid"
import RefinementList from "@modules/store/components/refinement-list"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"

import PaginatedProducts from "./paginated-products"

const StoreTemplate = async ({
  sortBy,
  page,
  searchQuery,
  countryCode,
}: {
  sortBy?: SortOptions
  page?: string
  searchQuery?: string
  countryCode: string
}) => {
  const pageNumber = normalizeStorePageNumber(page)
  const validSort: SortOptions | undefined =
    sortBy === "created_at" || sortBy === "price_asc" || sortBy === "price_desc"
      ? sortBy
      : undefined
  const sort: SortOptions = validSort ?? "created_at"
  const normalizedQuery = normalizeSearchQuery(searchQuery)
  const locale = resolveLocale(await getLocale())
  const t = dictionary[locale]

  return (
    <div
      className="flex flex-col small:flex-row small:items-start py-6 content-container"
      data-testid="category-container"
    >
      <RefinementList sortBy={sort} />
      <div className="w-full">
        <div className="mb-6 flex flex-col gap-4 small:flex-row small:items-center small:justify-between">
          <h1 className="text-2xl-semi" data-testid="store-page-title">
            {t.allProductsHeading}
          </h1>
          <form
            method="GET"
            className="flex items-center gap-2"
            data-testid="store-search-form"
          >
            {validSort && <input type="hidden" name="sortBy" value={validSort} />}
            <input
              type="search"
              name="q"
              defaultValue={normalizedQuery}
              placeholder={t.searchPlaceholder}
              maxLength={120}
              className="rounded border border-ui-border-base px-3 py-1.5 text-sm"
              data-testid="store-search-input"
            />
            <button
              type="submit"
              className="rounded bg-ui-fg-base px-3 py-1.5 text-sm font-medium text-ui-bg-base"
              data-testid="store-search-submit"
            >
              {t.searchButton}
            </button>
            {normalizedQuery && (
              <LocalizedClientLink
                href="/store"
                className="text-sm text-ui-fg-subtle hover:underline"
                data-testid="store-search-clear"
              >
                {t.searchClear}
              </LocalizedClientLink>
            )}
          </form>
        </div>
        <Suspense fallback={<SkeletonProductGrid />}>
          <PaginatedProducts
            sortBy={sort}
            page={pageNumber}
            searchQuery={normalizedQuery}
            countryCode={countryCode}
          />
        </Suspense>
      </div>
    </div>
  )
}

export default StoreTemplate
