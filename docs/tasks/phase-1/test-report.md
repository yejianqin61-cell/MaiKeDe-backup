# Phase 1 Baseline Test & Verification Report

- **Commit verified**: `5731487` (`fix(build): ensure backend and storefront production builds pass`)
- **Date**: 2026-12-06

## 1. Backend Unit Tests

- **Command**: `npm run test:unit` (in `maikede-backend/apps/backend`)
- **Result**: **PASS** (exit code `0`)
- **Summary**: `3 passed, 3 total` test suites; `69 passed, 69 total` tests; `0` snapshots; duration `5.863 s`.
- **Suites**:
  - `src/modules/paypal/__tests__/paypal-payment-provider.unit.spec.ts`
  - `src/lib/__tests__/review-input.unit.spec.ts`
  - `src/lib/__tests__/certification-gate.unit.spec.ts`

## 2. TypeScript Typecheck

| Workspace | Command | Result | Errors |
| --- | --- | --- | --- |
| `maikede-backend` | `npx tsc --noEmit -p apps/backend/tsconfig.json` | **PASS** (exit code `0`) | 0 |
| `maikede-storefront` | `npx tsc --noEmit` | **PASS** (exit code `0`) | 0 |

## 3. Production Builds

- **Status**: **PASS** (both `maikede-backend` and `maikede-storefront` production builds passed on commit `5731487`).

## 4. E2E Suite Inspection & Regression Results (`maikede-e2e`)

`maikede-e2e` is a standalone Playwright (`@playwright/test` 1.65.1) project targeting Chromium (`workers: 1`, `fullyParallel: false`).

### Existing E2E Specs

| Spec File | Coverage |
| --- | --- |
| `tests/home-i18n.spec.ts` | 2 tests: Homepage EN/ZH language switching (`Menu → Language → Chinese/English`) and bilingual product title rendering; product detail page EN/ZH caption switching on `maikede-test-product`. |
| `tests/checkout-admin.spec.ts` | 2 tests (serial): US checkout main tracer (`maikede-test-product` add-to-cart → cart → address/delivery → `Manual Payment` → order confirmation → Medusa Admin login & order list/detail check); `/dk` EUR region price (`€19.99`) and add-to-cart verification. |
| `tests/catalog-b1.spec.ts` | 3 tests: Store API verification of `Workwear` → `Jackets` category hierarchy and `maikede-catalog-sample` variants (`MKD-CAT-M`, `MKD-CAT-L`) + `metadata.description_en`/`description_zh`; browser verification of M/L variant selection, cart line items, and EN/ZH description switching. |
| `tests/order-regression.spec.ts` | 1 test: Phase A checkout regression using `maikede-catalog-sample` (`M` variant → cart → checkout → `Manual Payment` → order confirmation, without Medusa Admin verification). |

Support utilities live in `tests/support/env.ts`.

### E2E Regression Execution (2026-12-06)

- **Environment**: Medusa backend running at `http://localhost:9100`, Next.js storefront running at `http://localhost:8000`, Playwright Chromium installed (`npx playwright install chromium`).
- **Command**: `E2E_ADMIN_EMAIL=e2e-admin@maikede.local E2E_ADMIN_PASSWORD=e2e-admin-pass npx playwright test` (in `maikede-e2e`)
- **Result**: **FAIL** (exit code `1`)
- **Summary**: `4 passed`, `4 failed`, `1 did not run` (9 tests total; duration `1.7m`).

#### Per-Test Results

| # | Spec | Test Case | Status | Duration | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | `tests/catalog-b1.spec.ts:100:3` | `用例 1：Store API 里 Workwear/Jackets 父子关系可查，样品归属子类目` | **PASS** | `157ms` | Verified `Workwear` > `Jackets` and `maikede-catalog-sample` category link via Store API. |
| 2 | `tests/catalog-b1.spec.ts:128:3` | `用例 1b：Store API 里样品只有 MKD-CAT-M / MKD-CAT-L 两个规格` | **PASS** | `58ms` | Verified only `MKD-CAT-M` and `MKD-CAT-L` variants exist. |
| 3 | `tests/catalog-b1.spec.ts:153:3` | `用例 2+3：详情页 en/zh 描述逐字一致，M 与 L 分别加购且规格正确` | **FAIL** | `22.2s` | `add-product-button` remained `disabled` (`Out of stock`, 20s timeout at line 187). |
| 4 | `tests/catalog-b1.spec.ts:232:3` | `用例 2b：切到中文后描述变成「轻量样品外套。」，标题不变` | **PASS** | `5.5s` | Verified ZH description switching and unchanged product title. |
| 5 | `tests/checkout-admin.spec.ts:68:1` | `主链路：加购 → 结算 → Manual Payment 下单成功 → Admin 订单详情可见` | **FAIL** | `21.2s` | `add-product-button` remained `disabled` (`Out of stock`, 20s timeout at line 79). |
| 6 | `tests/checkout-admin.spec.ts:163:1` | `补缺验证：/dk 欧洲区详情页显示 EUR 价格且加购按钮可用` | **DID NOT RUN** | — | Skipped because `checkout-admin.spec.ts` runs in `serial` mode and test #5 failed. |
| 7 | `tests/home-i18n.spec.ts:23:3` | `英文首页展示测试商品；切到中文后 UI 文案变中文；切回英文恢复` | **PASS** | `4.2s` | Verified EN/ZH homepage switching and test product rendering. |
| 8 | `tests/home-i18n.spec.ts:48:3` | `详情页中英切换：说明文案随语言变化，商品标题不变` | **FAIL** | `21.1s` | `add-product-button` remained `disabled` (`Out of stock`, 20s timeout at line 60). |
| 9 | `tests/order-regression.spec.ts:21:1` | `Phase A 回归：样品加购 → 结算 → Manual Payment 下单成功（不含 Admin 核对）` | **FAIL** | `21.3s` | `add-product-button` remained `disabled` (`Out of stock`, 20s timeout at line 33). |

#### Failure Observation (Baseline `eb95b4f`)

- All 4 failures failed on the exact same assertion: `expect(locator).toBeEnabled()` for `getByTestId('add-product-button')` timed out after `20000ms` because the button rendered as `disabled` with text `Out of stock`.
- Read-only Store API inspection (`/store/products?handle=...&region_id=<us_region_id>&fields=*variants.inventory_quantity`) showed that both `maikede-test-product` (`MKD-TEST-001`) and `maikede-catalog-sample` (`MKD-CAT-M`, `MKD-CAT-L`) currently have `manage_inventory: true`, `allow_backorder: false`, and `inventory_quantity: null` (no available stock returned for the US sales channel/stock location in the active database).

### E2E Regression Execution After US Inventory Fix (2026-12-06, commit `f993c08`)

- **Commit under test**: `f993c08` (`fix(seed): link sales channel to stock location for US inventory`)
- **Environment**: Medusa backend running at `http://localhost:9100`, Next.js storefront running at `http://localhost:8000` (`next start -p 8000`), Playwright Chromium (`workers: 1`).
- **Command**: `E2E_ADMIN_EMAIL=e2e-admin@maikede.local E2E_ADMIN_PASSWORD=e2e-admin-pass npx playwright test` (in `maikede-e2e`)
- **Result**: **FAIL** (exit code `1`)
- **Summary**: `4 passed`, `4 failed`, `1 did not run` (9 tests total; duration `1.6m`).

#### Per-Test Results

| # | Spec | Test Case | Status | Duration | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | `tests/catalog-b1.spec.ts:100:3` | `用例 1：Store API 里 Workwear/Jackets 父子关系可查，样品归属子类目` | **PASS** | `254ms` | Verified `Workwear` > `Jackets` and `maikede-catalog-sample` category link via Store API. |
| 2 | `tests/catalog-b1.spec.ts:128:3` | `用例 1b：Store API 里样品只有 MKD-CAT-M / MKD-CAT-L 两个规格` | **PASS** | `57ms` | Verified only `MKD-CAT-M` and `MKD-CAT-L` variants exist. |
| 3 | `tests/catalog-b1.spec.ts:153:3` | `用例 2+3：详情页 en/zh 描述逐字一致，M 与 L 分别加购且规格正确` | **FAIL** | `21.4s` | `add-product-button` remained `disabled` (`Out of stock`, 20s timeout at line 187). |
| 4 | `tests/catalog-b1.spec.ts:232:3` | `用例 2b：切到中文后描述变成「轻量样品外套。」，标题不变` | **PASS** | `5.1s` | Verified ZH description switching and unchanged product title. |
| 5 | `tests/checkout-admin.spec.ts:68:1` | `主链路：加购 → 结算 → Manual Payment 下单成功 → Admin 订单详情可见` | **FAIL** | `21.0s` | `add-product-button` remained `disabled` (`Out of stock`, 20s timeout at line 79). |
| 6 | `tests/checkout-admin.spec.ts:163:1` | `补缺验证：/dk 欧洲区详情页显示 EUR 价格且加购按钮可用` | **DID NOT RUN** | — | Skipped because `checkout-admin.spec.ts` runs in `serial` mode and test #5 failed. |
| 7 | `tests/home-i18n.spec.ts:23:3` | `英文首页展示测试商品；切到中文后 UI 文案变中文；切回英文恢复` | **PASS** | `3.8s` | Verified EN/ZH homepage switching and test product rendering. |
| 8 | `tests/home-i18n.spec.ts:48:3` | `详情页中英切换：说明文案随语言变化，商品标题不变` | **FAIL** | `21.0s` | `add-product-button` remained `disabled` (`Out of stock`, 20s timeout at line 60). |
| 9 | `tests/order-regression.spec.ts:21:1` | `Phase A 回归：样品加购 → 结算 → Manual Payment 下单成功（不含 Admin 核对）` | **FAIL** | `21.3s` | `add-product-button` remained `disabled` (`Out of stock`, 20s timeout at line 33). |

#### Failure Observation (Post-Fix `f993c08`)

- Store API (`http://localhost:9100/store/products?...&fields=*variants.calculated_price,+variants.inventory_quantity`) now returns non-zero stock in both US (`reg_01M959PC9D6MQMZ7P8SC35431N`) and EU (`reg_01M959M0WYED4BZQNDYJ6TAT4D`): `MKD-TEST-001` has `inventory_quantity: 1000000`, and `MKD-CAT-M` / `MKD-CAT-L` each have `inventory_quantity: 100`.
- However, the running Next.js production storefront (`next start -p 8000`, started at `09:10` before the `09:16` seed fix) still renders `"inventory_quantity":0` and `Out of stock` on `http://localhost:8000/us/products/...` because `maikede-storefront/src/lib/data/products.ts` uses `cache: "force-cache"` and Next.js Data Cache (`.next/cache/fetch-cache`) continues serving the pre-fix cached Store API response. Clearing `.next/cache` / restarting the storefront server is required before re-running E2E.

### E2E Regression Execution After `.next/cache` Clear & Storefront Restart (2026-12-06)

- **Commit under test**: `f993c08` (`fix(seed): link sales channel to stock location for US inventory`; report base `841d30e`)
- **Environment**: Medusa backend running at `http://localhost:9100`, Next.js storefront restarted on `http://localhost:8000` after clearing `.next/cache`, Playwright Chromium (`workers: 1`).
- **Command**: `E2E_ADMIN_EMAIL=e2e-admin@maikede.local E2E_ADMIN_PASSWORD=e2e-admin-pass npx playwright test` (in `maikede-e2e`)
- **Result**: **PASS** (exit code `0`)
- **Summary**: `9 passed` (9 tests total; `0` failed, `0` skipped; duration `1.3m`).

#### Per-Test Results

| # | Spec | Test Case | Status | Duration | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | `tests/catalog-b1.spec.ts:100:3` | `用例 1：Store API 里 Workwear/Jackets 父子关系可查，样品归属子类目` | **PASS** | `155ms` | Verified `Workwear` > `Jackets` (`pcat_01M959K7XNW85FARH6T4EW8V9Z` > `pcat_01M959K7YE9Q1JJ06Z1R368PZ5`) and `prod_01M959MN19BXXHY3PH89ZJVTVG` category link. |
| 2 | `tests/catalog-b1.spec.ts:128:3` | `用例 1b：Store API 里样品只有 MKD-CAT-M / MKD-CAT-L 两个规格` | **PASS** | `55ms` | Verified `MKD-CAT-M` and `MKD-CAT-L` variants only. |
| 3 | `tests/catalog-b1.spec.ts:153:3` | `用例 2+3：详情页 en/zh 描述逐字一致，M 与 L 分别加购且规格正确` | **PASS** | `7.3s` | Added `MKD-CAT-M` and `MKD-CAT-L` to cart; verified `Variant: L \| Variant: M`. |
| 4 | `tests/catalog-b1.spec.ts:232:3` | `用例 2b：切到中文后描述变成「轻量样品外套。」，标题不变` | **PASS** | `5.6s` | Verified ZH description switching and unchanged product title. |
| 5 | `tests/checkout-admin.spec.ts:68:1` | `主链路：加购 → 结算 → Manual Payment 下单成功 → Admin 订单详情可见` | **PASS** | `42.8s` | Placed order `order_01M95AHRWXY7CN9ABD31VKQBAW` (`display_id=1`) via `Manual Payment` (`paypal options=0`); verified in Medusa Admin. |
| 6 | `tests/checkout-admin.spec.ts:163:1` | `补缺验证：/dk 欧洲区详情页显示 EUR 价格且加购按钮可用` | **PASS** | `3.4s` | Verified `/dk` EUR pricing and enabled add-to-cart button. |
| 7 | `tests/home-i18n.spec.ts:23:3` | `英文首页展示测试商品；切到中文后 UI 文案变中文；切回英文恢复` | **PASS** | `4.6s` | Verified EN/ZH homepage switching and test product rendering. |
| 8 | `tests/home-i18n.spec.ts:48:3` | `详情页中英切换：说明文案随语言变化，商品标题不变` | **PASS** | `3.3s` | Verified EN/ZH description switching and unchanged product title. |
| 9 | `tests/order-regression.spec.ts:21:1` | `Phase A 回归：样品加购 → 结算 → Manual Payment 下单成功（不含 Admin 核对）` | **PASS** | `9.5s` | Placed order `order_01M95AKCBDDB2HASPWX3JK88WE` for `MKD-CAT-M`. |

