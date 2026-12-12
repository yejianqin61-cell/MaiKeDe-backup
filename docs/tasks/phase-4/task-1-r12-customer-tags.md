# Task 1: 实现 R-12 用户画像与标签规则引擎

## 1. Where this task sits

- **Phase 4 · 会员与促销**, whose goal is that enterprise customers automatically receive profile tags on registration without duplicates.
- **This task moves R-12 用户画像与标签** into place: a deterministic rule engine derives tags from customer registration metadata (`company_name`, `account_type`, `country_code`) and merges them idempotently without duplicates.
- **Starts after**: Phase 3. **Waits on it**: Independent R-12 unit testing.

## 2. What the developer needs to know

**Read first**

- `maikede-backend/apps/backend/src/lib/` — existing pure helper modules (`certification-gate.ts`, `unpaid-order-timeout.ts`).

**Settled**

- Pure helper `deriveCustomerTags(input: { existingTags?: string[]; metadata?: Record<string, unknown> })` returns a deduplicated sorted array of tag strings.
- Rules:
  - If `metadata.account_type === "enterprise"` or non-empty `metadata.company_name`, add `"enterprise_buyer"`.
  - Otherwise add `"individual_buyer"`.
  - If `metadata.country_code` is a non-empty string, add `"region:<lowercase_code>"`.
  - Never duplicate existing tags.

**Edges and seam**

- Touches `maikede-backend/apps/backend/src/lib/customer-tags.ts` (new).
- Seam: `deriveCustomerTags()` + `tsc --noEmit`.

**Run**

- `cd maikede-backend && npx tsc --noEmit -p apps/backend/tsconfig.json`

**Unknowns**

- None.

## 3. The workflow

1. Create `maikede-backend/apps/backend/src/lib/customer-tags.ts` exporting `deriveCustomerTags`.
2. Run `npx tsc --noEmit -p apps/backend/tsconfig.json` in `maikede-backend` to verify 0 errors.
3. Commit with `feat(customers): add R-12 deterministic customer tag rule engine`.

## 4. The test cases

| Case | Input | Expected | Seam |
| --- | --- | --- | --- |
| 1 | `tsc --noEmit -p apps/backend/tsconfig.json` | Exit code 0 | `tsc` |
