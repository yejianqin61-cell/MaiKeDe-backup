"use server"

import { sdk } from "@lib/config"

export type SiteOpItem = {
  id: string
  type: "banner" | "category_rec" | "topic"
  title_en?: string | null
  title_zh?: string | null
  subtitle_en?: string | null
  subtitle_zh?: string | null
  image_url?: string | null
  link_url?: string | null
  category_handle?: string | null
  sort_order: number
}

export const listSiteOps = async (filters?: {
  type?: "banner" | "category_rec" | "topic"
  category_handle?: string
}): Promise<{ site_ops: SiteOpItem[]; count: number }> => {
  const query: Record<string, string> = {}
  if (filters?.type) query.type = filters.type
  if (filters?.category_handle) query.category_handle = filters.category_handle
  return sdk.client
    .fetch<{ site_ops: SiteOpItem[]; count: number }>("/store/site-ops", {
      method: "GET",
      query,
      cache: "no-store",
    })
    .catch(() => ({ site_ops: [], count: 0 }))
}
