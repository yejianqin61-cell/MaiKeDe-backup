# Task 2: 验证前后台生产构建

## 1. Where this task sits

- **Phase 1 · 锁定可交易基线**, whose goal is that the test site can re-run orders and baseline checks pass.
- **This task moves R-19 部署、回归与移交** into place: both backend and storefront produce clean production builds.
- **Starts after**: Task 1 (TypeScript typecheck). **Waits on it**: Task 3 (Baseline test & E2E verification).

## 2. What the developer needs to know

**Read first**

- `maikede-backend/apps/backend/package.json` — `build` script (`medusa build`).
- `maikede-storefront/package.json` — `build` script (`next build`).

**Settled**

- Production build must succeed without disabling ESLint or TypeScript checks in `next.config.*` if they are currently enabled.

**Edges and seam**

- Touches build configuration only if build fails.
- Seam: `npm run build` in `maikede-backend/apps/backend` and `maikede-storefront`.

**Run**

- `cd maikede-backend/apps/backend && npm run build`
- `cd maikede-storefront && npm run build`

**Unknowns**

- If `next build` requires a running backend or environment variables (e.g. `NEXT_PUBLIC_MEDUSA_BACKEND_URL`), check `.env.example` or stop and escalate.

## 3. The workflow

1. Read `maikede-backend/apps/backend/package.json` and `maikede-storefront/package.json`, then restate this task in one line.
2. Run `npm run build` in `maikede-backend/apps/backend`. Fix any build issues.
3. Run `npm run build` in `maikede-storefront`. Fix any build issues.
4. Commit any necessary fixes with `fix(build): ensure backend and storefront production builds pass`.

## 4. The test cases

| Case | Input | Expected | Seam |
| --- | --- | --- | --- |
| 1 | `npm run build` in `maikede-backend/apps/backend` | Exit code 0 | `medusa build` |
| 2 | `npm run build` in `maikede-storefront` | Exit code 0 | `next build` |
