# Task 3: 修复 R-4 评价与问答链接表 isList: true 基数约束

## 1. Where this task sits

- **Phase 2 · B2 内容收口**, whose goal is that customers can view reviews, ask multiple questions, and browse operational content.
- **This task fixes a blocking defect in R-4 评价与问答**: `product-question-product.ts`, `review-product.ts`, and `review-customer.ts` omitted `isList: true`, causing the 2nd question or review on a product to fail with `Cannot create multiple links between 'review' and 'product'`.
- **Starts after**: Phase 2 Task 1 & R-4 QA report. **Waits on it**: Independent R-4 E2E re-run.

## 2. What the developer needs to know

**Read first**

- `maikede-backend/apps/backend/src/links/product-question-product.ts`
- `maikede-backend/apps/backend/src/links/review-product.ts`
- `maikede-backend/apps/backend/src/links/review-customer.ts`

**Settled**

- In Medusa v2 `defineLink`, a many-to-one link (many reviews/questions per product/customer) requires `isList: true` on the `linkable` object of the "many" side (`review` / `productQuestion`).

**Edges and seam**

- Touches `maikede-backend/apps/backend/src/links/{product-question-product,review-product,review-customer}.ts`.
- Seam: `POST /store/questions` (2nd question on the same product) and `tsc --noEmit`.

**Run**

- `cd maikede-backend && npx tsc --noEmit -p apps/backend/tsconfig.json`

**Unknowns**

- If `medusa db:sync-links` is needed after changing `isList: true`, run `cd maikede-backend/apps/backend && npx medusa db:sync-links`.

## 3. The workflow

1. Read the three link files, then restate this task in one line.
2. Add `isList: true` to the `ReviewModule.linkable.productQuestion` / `ReviewModule.linkable.review` side in all three files.
3. Run `npx tsc --noEmit -p apps/backend/tsconfig.json` in `maikede-backend`.
4. Commit with `fix(r4): set isList true on review and question links`.

## 4. The test cases

| Case | Input | Expected | Seam |
| --- | --- | --- | --- |
| 1 | `npx tsc --noEmit -p apps/backend/tsconfig.json` | Exit code 0 | `tsc` |
