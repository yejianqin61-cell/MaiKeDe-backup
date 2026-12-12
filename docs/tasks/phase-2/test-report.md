# Phase 2 Test & Verification Report

- **Commit under test**: `54269c6` (`fix(site-ops): remove duplicate nested %5Bid%5D directory`, following `6382472` R-4 link cardinality fix and `3d8fe58` R-14 site-ops)
- **Previous baseline tested**: `59a000f` (`feat(storefront): integrate R-4 reviews and Q&A on product detail page`)
- **Date**: 2026-12-06
- **Environment**:
  - Storefront: `http://localhost:8000` (Next.js production build)
  - Backend: `http://localhost:9100` (Medusa server + Admin at `/app`)
  - E2E Runner: `@playwright/test` (`chromium`, `workers: 1`, `fullyParallel: false`)

## 1. Existing E2E Regression Suite (`maikede-e2e`)

Executed at `59a000f` prior to adding the R-4 spec to confirm zero regressions across Phase A & Phase B1 flows after integrating R-4 into the storefront.

- **Command**: `E2E_ADMIN_EMAIL=e2e-admin@maikede.local E2E_ADMIN_PASSWORD=e2e-admin-pass npx playwright test` (in `maikede-e2e`)
- **Result**: **PASS** (exit code `0`)
- **Summary**: `9 passed` (`0` failed, `0` skipped; duration `1.1m`)

| # | Spec | Test Case | Status | Duration | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | `tests/catalog-b1.spec.ts:100:3` | `用例 1：Store API 里 Workwear/Jackets 父子关系可查，样品归属子类目` | **PASS** | `150ms` | `Workwear` (`pcat_01M959K7XNW85FARH6T4EW8V9Z`) > `Jackets` (`pcat_01M959K7YE9Q1JJ06Z1R368PZ5`), product `prod_01M959MN19BXXHY3PH89ZJVTVG`. |
| 2 | `tests/catalog-b1.spec.ts:128:3` | `用例 1b：Store API 里样品只有 MKD-CAT-M / MKD-CAT-L 两个规格` | **PASS** | `69ms` | Verified `MKD-CAT-M` and `MKD-CAT-L` variants only. |
| 3 | `tests/catalog-b1.spec.ts:153:3` | `用例 2+3：详情页 en/zh 描述逐字一致，M 与 L 分别加购且规格正确` | **PASS** | `7.1s` | Added `MKD-CAT-M` and `MKD-CAT-L`; cart showed `Variant: L \| Variant: M`. |
| 4 | `tests/catalog-b1.spec.ts:232:3` | `用例 2b：切到中文后描述变成「轻量样品外套。」，标题不变` | **PASS** | `5.4s` | Verified ZH description switching and unchanged title. |
| 5 | `tests/checkout-admin.spec.ts:68:1` | `主链路：加购 → 结算 → Manual Payment 下单成功 → Admin 订单详情可见` | **PASS** | `27.9s` | Placed order `order_01M95AZFP1KFNKKVX0J3KWE8CY` (`display_id=3`) via `Manual Payment` (`paypal options=0`); verified in Medusa Admin. |
| 6 | `tests/checkout-admin.spec.ts:163:1` | `补缺验证：/dk 欧洲区详情页显示 EUR 价格且加购按钮可用` | **PASS** | `3.9s` | Verified `/dk` EUR pricing and enabled add-to-cart button. |
| 7 | `tests/home-i18n.spec.ts:23:3` | `英文首页展示测试商品；切到中文后 UI 文案变中文；切回英文恢复` | **PASS** | `5.7s` | Verified EN/ZH homepage switching and test product rendering. |
| 8 | `tests/home-i18n.spec.ts:48:3` | `详情页中英切换：说明文案随语言变化，商品标题不变` | **PASS** | `4.1s` | Verified EN/ZH detail page switching and unchanged title. |
| 9 | `tests/order-regression.spec.ts:21:1` | `Phase A 回归：样品加购 → 结算 → Manual Payment 下单成功（不含 Admin 核对）` | **PASS** | `9.7s` | Placed order `order_01M95B0RA9SCKVPF87355BM4FN` for `MKD-CAT-M`. |

## 2. R-4 Reviews & Q&A Verification (`tests/r4-reviews-qa.spec.ts`)

### Re-run After Link Cardinality Fix (`6382472`)

Re-executed `maikede-e2e/tests/r4-reviews-qa.spec.ts` after `6382472` (`fix(r4): set isList true on review and question links`) and backend restart on `:9100`.

- **Command**: `npx playwright test tests/r4-reviews-qa.spec.ts` (in `maikede-e2e`)
- **Result**: **PASS** (exit code `0` — `2 passed`, `0 failed`; duration `4.4s`)
- **R-4 Status**: **PASS** for Store Q&A multi-question creation/persistence, public reviews/Q&A endpoints, and unauthenticated review rejection.

| # | Test Case | Status | Duration | Observations |
| --- | --- | --- | --- | --- |
| 1 | `API: GET /store/products/:id/reviews, POST /store/questions, GET /store/questions?product_id=:id` | **PASS** | `376ms` | Verified `prod_01M959MN19BXXHY3PH89ZJVTVG`: publishable key enforcement (`400` when missing), `GET /reviews` (`200`, no PII), unauth `POST /reviews` (`401`), forged `asker_id` rejected (`400`), `POST /store/questions` (`201`, `pque_01M95BN4QW0FS22M2BJERY0DT8`, `status: "published"`), and `GET /store/questions?product_id=:id` (`200`, returned question without `asker_id`/`email`). |
| 2 | `UI: Product detail page renders Reviews & Q&A and allows submitting a question` | **PASS** | `3.1s` | Verified `[data-testid="product-reviews-qa-section"]`, Reviews & Q&A forms, `401` `[data-testid="review-error"]` on guest review submit, **multi-question creation** via UI (`POST /store/questions` returned `201`), `[data-testid="question-success"]`, and reload persistence for `E2E UI Question 1796550073073: What fabric weight is used?`. |

### Previous Failure History (Resolved in `6382472`)

- On `59a000f`, test #2 failed with `HTTP 400` (`Cannot create multiple links between 'review' and 'product'`) on the 2nd question because `defineLink` lacked `isList: true`. Resolved in `6382472` across `product-question-product.ts`, `review-product.ts`, and `review-customer.ts`.

## 3. R-14 Site Operations Verification (`/admin/site-ops`, `/store/site-ops`, Homepage)

Verified end-to-end against `http://localhost:9100` and `http://localhost:8000/us` on commit `54269c6`.

- **Result**: **PASS**

| # | Check | Status | Observations |
| --- | --- | --- | --- |
| 1 | Admin authentication (`POST /auth/user/emailpass`) | **PASS** | Authenticated `e2e-admin@maikede.local` (`200 OK`, JWT issued). |
| 2 | Create active banner (`POST /admin/site-ops`) | **PASS** | Created `sops_01M95BNXWQ9702C2WQSV5MK9BR` (`type: "banner"`, `title_en: "R14 Active Banner 1796550096776"`, `is_active: true`) with `201 Created`. |
| 3 | Public Store API read (`GET /store/site-ops`) | **PASS** | `200 OK`, `count: 1`, returned `sops_01M95BNXWQ9702C2WQSV5MK9BR`. |
| 4 | Homepage live rendering (`http://localhost:8000/us`) | **PASS** | Playwright Chromium verified `[data-testid="site-ops-banners"]` and `[data-testid="banner-sops_01M95BNXWQ9702C2WQSV5MK9BR"]` rendered `"R14 Active Banner 1796550096776"`, `"Phase 2 Site-Ops Verification Banner"`, and `"Learn More"`. |
| 5 | Schedule & active filtering (`end_at` in past & `is_active: false`) | **PASS** | Created expired banner `sops_01M95BNXY8837027MZGZ63JCDS` (`end_at: "2020-01-01T00:00:00.000Z"`, `201`) and inactive banner `sops_01M95BNXYQDS7P5VHQMX940855` (`is_active: false`, `201`). `GET /admin/site-ops` listed all 3 IDs; `GET /store/site-ops` returned only `sops_01M95BNXWQ9702C2WQSV5MK9BR` (excluding both expired and inactive items); `http://localhost:8000/us` did not render expired or inactive titles. |
| 6 | Test data cleanup (`DELETE /admin/site-ops/:id`) | **PASS** | Deleted all 3 test items (`200 OK`, `deleted: true`); post-cleanup `GET /admin/site-ops` confirmed `count: 0`. |

## 4. Remaining Unverified R-4 Items

The following R-4 acceptance scenarios remain untested in this pass (requiring an authenticated customer account with a completed order):
- Authenticated verified-buyer review creation (`POST /store/products/:id/reviews` returning `201`) and UI review list rendering + average rating update.
- Duplicate review rejection, unpurchased-product review rejection, review image validation/upload/readback (`POST /store/products/:id/reviews/images`), and low-rating (`<= 2`) `flagged` / `flagged_count` behavior.
