# Task 2: 实现 R-14 站内运营位（后端排期接口 + 前台实时渲染）

## 1. Where this task sits

- **Phase 2 · B2 内容收口**, whose goal is that operations can publish operational content and customers can browse it.
- **This task moves R-14 站内运营位** into place: Admin API manages Banners, Category Recommendations, and Topics with `start_at` / `end_at` / `is_active`, and Storefront renders active items without stale cache.
- **Starts after**: Phase 2 Task 1 (R-4 storefront). **Waits on it**: Independent R-14 API & schedule boundary verification.

## 2. What the developer needs to know

**Read first**

- `maikede-backend/apps/backend/medusa-config.ts` — how custom modules (like `inquiry` and `review`) are registered.
- `maikede-backend/apps/backend/src/modules/inquiry/` — pattern for a lightweight Medusa v2 custom module + Admin/Store API routes.
- `maikede-storefront/src/app/[countryCode]/(main)/page.tsx` — homepage server component where operational banners/topics render.

**Settled**

- Storefront fetches `/store/site-ops` with `cache: "no-store"` so scheduled start/end and manual takedown take effect immediately.
- `GET /store/site-ops` filters `is_active === true`, `(start_at === null || start_at <= now)`, and `(end_at === null || end_at >= now)` in UTC.

**Edges and seam**

- Touches `maikede-backend/apps/backend/src/modules/site-ops/**`, `src/api/admin/site-ops/**`, `src/api/store/site-ops/**`, `medusa-config.ts`, and `maikede-storefront/src/modules/home/**`.
- Seam: `GET/POST /admin/site-ops`, `GET /store/site-ops`, and Storefront homepage rendering.

**Run**

- `cd maikede-backend/apps/backend && npx medusa db:generate site_ops && npx medusa db:migrate`
- `cd maikede-backend && npx tsc --noEmit -p apps/backend/tsconfig.json`
- `cd maikede-storefront && npx tsc --noEmit && npm run build`

**Unknowns**

- If `medusa db:generate site_ops` fails due to Medusa v2 model syntax, check `src/modules/inquiry/models/` for exact `model.define(...)` syntax and stop if blocked.

## 3. The workflow

1. Read `medusa-config.ts`, `src/modules/inquiry/`, and `maikede-storefront/src/app/[countryCode]/(main)/page.tsx`, then restate this task in one line.
2. Create `site_ops` module in `maikede-backend/apps/backend/src/modules/site-ops/` with `SiteOpItem` model (`type`: `banner | category_rec | topic`, `title_en`, `title_zh`, `subtitle_en`, `subtitle_zh`, `image_url`, `link_url`, `category_handle`, `start_at`, `end_at`, `is_active`, `sort_order`) and register it in `medusa-config.ts`.
3. Generate and run DB migration (`npx medusa db:generate site_ops && npx medusa db:migrate`).
4. Add `GET/POST /admin/site-ops`, `POST/DELETE /admin/site-ops/:id`, and `GET /store/site-ops` routes.
5. Render active `site-ops` banners/topics on `maikede-storefront` homepage with `cache: "no-store"`.
6. Run `tsc --noEmit` on both backend and storefront, and `npm run build` on storefront.
7. Commit with `feat(site-ops): add R-14 scheduled banners, category recs, and topics`.

## 4. The test cases

| Case | Input | Expected | Seam |
| --- | --- | --- | --- |
| 1 | `POST /admin/site-ops` with active banner | Created with 200/201, visible in `GET /store/site-ops` | Admin & Store API |
| 2 | `POST /admin/site-ops` with `end_at` in the past or `is_active: false` | Excluded from `GET /store/site-ops` | Store API |
| 3 | `tsc --noEmit` (backend & storefront) + `npm run build` (storefront) | Exit code 0 | `tsc` & `next build` |
