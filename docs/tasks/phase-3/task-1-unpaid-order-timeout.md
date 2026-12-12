# Task 1: 实现 R-7 未付款订单超时自动取消定时任务

## 1. Where this task sits

- **Phase 3 · 交易闭环**, whose goal is that orders flow cleanly from payment to fulfillment/completion and unpaid orders release inventory on timeout.
- **This task moves R-7 订单全流程** into place: a scheduled job cancels unpaid orders after `UNPAID_ORDER_TIMEOUT_MINUTES` (default 30) without touching paid/captured orders.
- **Starts after**: Phase 2. **Waits on it**: Independent Phase 3 job & unit/API verification.

## 2. What the developer needs to know

**Read first**

- `maikede-backend/apps/backend/src/jobs/` (if it exists) or Medusa v2 scheduled job convention (`export default async function (container: MedusaContainer)` + `export const config = { name, schedule }`).
- `@medusajs/medusa/core-flows` — `cancelOrderWorkflow`.

**Settled**

- Only cancel orders where `status === "pending"` AND `payment_status` is NOT `"captured"` and NOT `"authorized"` (i.e. `not_paid` / `awaiting`).
- Timeout defaults to `30` minutes (`Number(process.env.UNPAID_ORDER_TIMEOUT_MINUTES || 30)`).
- Export a pure helper `shouldCancelUnpaidOrder(order, cutoffDate)` so it can be unit-tested cleanly.

**Edges and seam**

- Touches `maikede-backend/apps/backend/src/jobs/cancel-unpaid-orders.ts` and `maikede-backend/apps/backend/src/lib/unpaid-order-timeout.ts`.
- Seam: `shouldCancelUnpaidOrder(order, cutoffDate)` + `tsc --noEmit`.

**Run**

- `cd maikede-backend && npx tsc --noEmit -p apps/backend/tsconfig.json`

**Unknowns**

- If `cancelOrderWorkflow` requires specific fields or throws on already-canceled orders, wrap each order cancellation in `try/catch` and log the error without aborting the batch.

## 3. The workflow

1. Create `maikede-backend/apps/backend/src/lib/unpaid-order-timeout.ts` with `shouldCancelUnpaidOrder(order, cutoffDate)` and `getUnpaidOrderCutoff(now, timeoutMinutes)`.
2. Create `maikede-backend/apps/backend/src/jobs/cancel-unpaid-orders.ts` using `ContainerRegistrationKeys.QUERY` and `cancelOrderWorkflow(container)`.
3. Run `npx tsc --noEmit -p apps/backend/tsconfig.json` in `maikede-backend` to verify 0 errors.
4. Commit with `feat(orders): add R-7 unpaid order timeout cancellation job`.

## 4. The test cases

| Case | Input | Expected | Seam |
| --- | --- | --- | --- |
| 1 | `tsc --noEmit -p apps/backend/tsconfig.json` | Exit code 0 | `tsc` |
