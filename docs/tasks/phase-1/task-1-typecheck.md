# Task 1: 修复前后台 TypeScript 类型检查

## 1. Where this task sits

- **Phase 1 · 锁定可交易基线**, whose goal is that the test site can re-run orders and baseline checks pass.
- **This task moves R-19 部署、回归与移交** into place: both backend and storefront pass `tsc --noEmit` without errors.
- **Starts after**: `npm install` completes in `maikede-backend` and `maikede-storefront`. **Waits on it**: Task 2 (Production build).

## 2. What the developer needs to know

**Read first**

- `maikede-backend/apps/backend/tsconfig.json` — why `jest` globals (`describe`, `it`, `expect`, `beforeAll`) fail typecheck.
- `maikede-storefront/tsconfig.json` — storefront TypeScript compiler options and strictness settings.

**Settled**

- Do not disable `strict` mode or add `skipLibCheck` if not already present just to hide real type errors; only add missing `@types/jest` to `types` or fix actual type mismatches.
- Keep all existing runtime behavior unchanged.

**Edges and seam**

- Touches `maikede-backend/apps/backend/tsconfig.json` (and any files with real type errors) and `maikede-storefront/**`.
- Seam: `npx tsc --noEmit` in both workspaces.

**Run**

- `cd maikede-backend && npx tsc --noEmit -p apps/backend/tsconfig.json`
- `cd maikede-storefront && npx tsc --noEmit`

**Unknowns**

- If a type error in `maikede-storefront` is caused by missing generated Medusa types or Next.js `.next/types`, stop and escalate.

## 3. The workflow

1. Read `maikede-backend/apps/backend/tsconfig.json` and `maikede-storefront/tsconfig.json`, then restate this task in one line.
2. Run `npx tsc --noEmit -p apps/backend/tsconfig.json` in `maikede-backend` and fix all reported errors.
3. Run `npx tsc --noEmit` in `maikede-storefront` and fix all reported errors.
4. Re-run both commands to confirm 0 errors.
5. Commit with `fix(typecheck): resolve backend and storefront tsc errors`.

## 4. The test cases

| Case | Input | Expected | Seam |
| --- | --- | --- | --- |
| 1 | `npx tsc --noEmit -p apps/backend/tsconfig.json` | Exit code 0, 0 errors | `tsc` |
| 2 | `npx tsc --noEmit` in `maikede-storefront` | Exit code 0, 0 errors | `tsc` |
