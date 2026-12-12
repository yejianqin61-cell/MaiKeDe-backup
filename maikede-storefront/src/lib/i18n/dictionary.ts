/**
 * Minimal UI string table for the Phase A language switch (cookie-based,
 * see docs/tasks/phase-a/frontend-01-storefront-skeleton.md). Not a full i18n
 * framework — just enough to prove the switch works without touching routes.
 */
export type SupportedLocale = "en" | "zh"

export const dictionary = {
  en: {
    heroTitle: "Ecommerce Starter Template",
    heroSubtitle: "Powered by Medusa and Next.js",
    allProductsHeading: "All products",
    productDetailCaption: "Product details",
    navStore: "Store",
    navAccount: "Account",
    navCart: "Cart",
    searchPlaceholder: "Search products (EN / 中文)…",
    searchButton: "Search",
    searchClear: "Clear",
    noProductsFound: "No matching products found.",
  },
  zh: {
    heroTitle: "电商骨架模板",
    heroSubtitle: "基于 Medusa 与 Next.js 构建",
    allProductsHeading: "全部商品",
    productDetailCaption: "商品详情",
    navStore: "商城",
    navAccount: "账号",
    navCart: "购物车",
    searchPlaceholder: "搜索商品（支持中英文关键词）…",
    searchButton: "搜索",
    searchClear: "清除",
    noProductsFound: "未找到匹配的商品。",
  },
} satisfies Record<SupportedLocale, Record<string, string>>

export const resolveLocale = (locale: string | null): SupportedLocale =>
  locale?.toLowerCase().startsWith("zh") ? "zh" : "en"
