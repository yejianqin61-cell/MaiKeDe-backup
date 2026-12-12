import { SiteOpItem } from "@lib/data/site-ops"
import { SupportedLocale } from "@lib/i18n/dictionary"
import { safeStorefrontHref } from "@lib/util/bilingual"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

function PlacementLink({
  href,
  className,
  testId,
  children,
}: {
  href: string
  className?: string
  testId?: string
  children: React.ReactNode
}) {
  if (href.startsWith("/")) {
    return (
      <LocalizedClientLink href={href} className={className} data-testid={testId}>
        {children}
      </LocalizedClientLink>
    )
  }
  return (
    <a
      href={href}
      className={className}
      data-testid={testId}
      rel="noopener noreferrer"
    >
      {children}
    </a>
  )
}

export default function SiteOpsShowcase({
  items,
  locale,
}: {
  items: SiteOpItem[]
  locale: SupportedLocale
}) {
  if (!items.length) return null

  const banners = items.filter((item) => item.type === "banner")
  const categoryRecs = items.filter((item) => item.type === "category_rec")
  const topics = items.filter((item) => item.type === "topic")

  const pickText = (en?: string | null, zh?: string | null) =>
    locale === "zh" ? zh || en || "" : en || zh || ""

  return (
    <div className="space-y-8" data-testid="site-ops-showcase">
      {banners.length > 0 && (
        <div className="content-container pt-6 space-y-4" data-testid="site-ops-banners">
          {banners.map((banner) => {
            const title = pickText(banner.title_en, banner.title_zh)
            const subtitle = pickText(banner.subtitle_en, banner.subtitle_zh)
            const linkHref = banner.link_url ? safeStorefrontHref(banner.link_url, "") : ""
            const imageSrc = banner.image_url ? safeStorefrontHref(banner.image_url, "", 1024) : ""
            return (
              <div
                key={banner.id}
                className="relative overflow-hidden rounded-lg border border-ui-border-base bg-ui-bg-subtle p-8"
                data-testid={`site-op-banner-${banner.id}`}
              >
                {imageSrc && (
                  <img
                    src={imageSrc}
                    alt={title}
                    className="mb-4 max-h-56 w-full rounded object-cover"
                  />
                )}
                {title && <h2 className="text-2xl font-semibold text-ui-fg-base mb-2">{title}</h2>}
                {subtitle && <p className="text-ui-fg-subtle mb-4">{subtitle}</p>}
                {linkHref && (
                  <PlacementLink
                    href={linkHref}
                    className="inline-block rounded bg-ui-fg-base px-4 py-2 text-sm font-medium text-ui-bg-base"
                  >
                    {locale === "zh" ? "了解详情" : "Learn more"}
                  </PlacementLink>
                )}
              </div>
            )
          })}
        </div>
      )}

      {categoryRecs.length > 0 && (
        <div className="content-container" data-testid="site-ops-category-recs">
          <h2 className="text-xl font-semibold mb-4">
            {locale === "zh" ? "精选推荐分类" : "Recommended categories"}
          </h2>
          <div className="grid grid-cols-1 small:grid-cols-2 medium:grid-cols-4 gap-4">
            {categoryRecs.map((rec) => {
              const title = pickText(rec.title_en, rec.title_zh)
              const subtitle = pickText(rec.subtitle_en, rec.subtitle_zh)
              const validCategoryHandle =
                typeof rec.category_handle === "string" &&
                /^[a-z0-9][a-z0-9-_]{0,127}$/i.test(rec.category_handle.trim())
                  ? rec.category_handle.trim()
                  : null
              const fallbackCategory = validCategoryHandle
                ? `/categories/${validCategoryHandle}`
                : "/store"
              const target = safeStorefrontHref(rec.link_url || fallbackCategory, fallbackCategory)
              const imageSrc = rec.image_url ? safeStorefrontHref(rec.image_url, "", 1024) : ""
              return (
                <PlacementLink
                  key={rec.id}
                  href={target}
                  testId={`category-rec-${rec.id}`}
                  className="block rounded-lg border border-ui-border-base bg-ui-bg-subtle p-4 hover:border-ui-border-interactive"
                >
                  {imageSrc && (
                    <img
                      src={imageSrc}
                      alt={title}
                      className="mb-3 h-32 w-full rounded object-cover"
                    />
                  )}
                  <h3 className="font-medium text-ui-fg-base">{title}</h3>
                  {subtitle && <p className="mt-1 text-xs text-ui-fg-subtle">{subtitle}</p>}
                </PlacementLink>
              )
            })}
          </div>
        </div>
      )}

      {topics.length > 0 && (
        <div className="content-container space-y-4" data-testid="site-ops-topics">
          {topics.map((topic) => {
            const title = pickText(topic.title_en, topic.title_zh)
            const subtitle = pickText(topic.subtitle_en, topic.subtitle_zh)
            const linkHref = topic.link_url ? safeStorefrontHref(topic.link_url, "") : ""
            return (
              <div
                key={topic.id}
                className="rounded-lg border border-ui-border-base bg-ui-bg-field p-6"
                data-testid={`topic-${topic.id}`}
              >
                {title && <h3 className="text-lg font-semibold text-ui-fg-base mb-1">{title}</h3>}
                {subtitle && <p className="text-sm text-ui-fg-subtle mb-3">{subtitle}</p>}
                {linkHref && (
                  <PlacementLink
                    href={linkHref}
                    className="text-sm font-medium text-ui-fg-interactive hover:underline"
                  >
                    {locale === "zh" ? "查看专题 →" : "Explore topic →"}
                  </PlacementLink>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
