# Task 3: 修复 US 地区样品库存为 Out of stock 的基线问题

## 1. Where this task sits

- **Phase 1 · 锁定可交易基线**, whose goal is that the test site can re-run orders and baseline checks pass.
- **This task moves R-2 国际站双语顾客端 & R-19 部署、回归与移交** into place: `maikede-test-product` and `maikede-catalog-sample` have non-zero `inventory_quantity` in the US region.
- **Starts after**: Task 2 (Production build). **Waits on it**: Independent E2E regression re-run.

## 2. What the developer needs to know

**Read first**

- `maikede-backend/apps/backend/src/migration-scripts/us-region-store-api.ts` — how the US region, sales channel, and stock location are linked.
- `maikede-backend/apps/backend/src/migration-scripts/catalog-sample.ts` — how `maikede-catalog-sample` inventory is stocked.

**Settled**

- Do not disable `manage_inventory` or enable `allow_backorder` as a workaround; fix the stock location <-> sales channel link (or inventory levels) so `inventory_quantity > 0` for the US region.

**Edges and seam**

- Touches `maikede-backend/apps/backend/src/migration-scripts/us-region-store-api.ts` (or a new idempotent migration script).
- Seam: Store API `/store/products?handle=maikede-catalog-sample&region_id=<us_region_id>&fields=*variants.inventory_quantity`.

**Run**

- `cd maikede-backend/apps/backend && npx medusa exec ./src/migration-scripts/us-region-store-api.ts`

**Unknowns**

- If the US region's sales channel is already linked to a stock location and `inventory_quantity` is still `null`, check `stock_location_sales_channel` link in Medusa and escalate if unclear.

## 3. The workflow

1. Read `us-region-store-api.ts` and `catalog-sample.ts`, then restate this task in one line.
2. Ensure the default sales channel (used by US region) is linked to `"European Warehouse"` (or the stock location holding the inventory) so `inventory_quantity` resolves for US store API queries.
3. Run the script against the local DB and verify via `curl` to `http://localhost:9100/store/products` that `inventory_quantity` is `> 0`.
4. Commit with `fix(seed): link sales channel to stock location for US inventory`.

## 4. The test cases

| Case | Input | Expected | Seam |
| --- | --- | --- | --- |
| 1 | `GET /store/products?handle=maikede-catalog-sample&region_id=<us_id>&fields=*variants.inventory_quantity` | `inventory_quantity > 0` for `MKD-CAT-M` and `MKD-CAT-L` | Store API |
