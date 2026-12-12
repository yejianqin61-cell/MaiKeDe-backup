# Task 1: 实现 R-10 销售报表聚合逻辑与 Admin 报表接口

## 1. Where this task sits

- **Phase 5 · 后台作业与验收**, whose goal is that operations can query sales reports and reconcile them against orders.
- **This task moves R-10 销售报表** into place: a pure aggregation helper `aggregateSalesReport(orders)` computes gross sales, order count, average order value (AOV), refunded amount, and refund rate, exposed via `GET /admin/reports/sales`.
- **Starts after**: Phase 3. **Waits on it**: Independent R-10 unit testing.

## 2. What the developer needs to know

**Read first**

- `maikede-backend/apps/backend/src/api/admin/site-ops/route.ts` — pattern for Admin API route in Medusa v2.

**Settled**

- Pure helper `aggregateSalesReport(orders: Array<{ status?: string; total?: number; refunded_total?: number }>)`:
  - Excludes `canceled` orders from `order_count` and `gross_sales`.
  - `average_order_value = order_count > 0 ? Math.round((gross_sales / order_count) * 100) / 100 : 0`.
  - `refund_rate = gross_sales > 0 ? Math.round((refunded_total / gross_sales) * 10000) / 10000 : 0`.
- `GET /admin/reports/sales` queries orders via `ContainerRegistrationKeys.QUERY` and returns `{ gross_sales, order_count, average_order_value, refunded_total, refund_rate }`.

**Edges and seam**

- Touches `maikede-backend/apps/backend/src/lib/sales-report.ts` and `maikede-backend/apps/backend/src/api/admin/reports/sales/route.ts`.
- Seam: `aggregateSalesReport()` + `GET /admin/reports/sales` + `tsc --noEmit`.

**Run**

- `cd maikede-backend && npx tsc --noEmit -p apps/backend/tsconfig.json`

**Unknowns**

- None.

## 3. The workflow

1. Create `maikede-backend/apps/backend/src/lib/sales-report.ts` exporting `aggregateSalesReport`.
2. Create `maikede-backend/apps/backend/src/api/admin/reports/sales/route.ts` with `GET` handler.
3. Run `npx tsc --noEmit -p apps/backend/tsconfig.json` in `maikede-backend` to verify 0 errors.
4. Commit with `feat(reports): add R-10 sales report aggregation and admin endpoint`.

## 4. The test cases

| Case | Input | Expected | Seam |
| --- | --- | --- | --- |
| 1 | `tsc --noEmit -p apps/backend/tsconfig.json` | Exit code 0 | `tsc` |
