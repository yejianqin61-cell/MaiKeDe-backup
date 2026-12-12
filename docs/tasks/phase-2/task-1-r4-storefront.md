# Task 1: 商品详情页接入 R-4 评价与问答

## 1. Where this task sits

- **Phase 2 · B2 内容收口**, whose goal is that customers can view reviews, ask questions, submit inquiries, and browse operational content.
- **This task moves R-4 评价与问答** into place: product detail page displays public reviews (with average rating) and public Q&A, and allows submitting a review (authenticated buyer) or question (anonymous or authenticated).
- **Starts after**: Phase 1 baseline. **Waits on it**: Independent R-4 API & E2E verification.

## 2. What the developer needs to know

**Read first**

- `docs/tasks/phase-b2/r4-backend-contract.md` — exact R-4 Store API endpoints, request/response shapes, and constraints.
- `maikede-storefront/src/modules/products/templates/index.tsx` — where `ProductInquiry` is mounted on the product detail page.
- `maikede-storefront/src/modules/products/components/product-inquiry/index.tsx` — pattern for client-side Store API calls with `sdk` / `fetch` and bilingual EN/ZH UI.

**Settled**

- Use the existing R-4 backend routes (`GET/POST /store/products/:id/reviews`, `GET/POST /store/questions`); do not modify backend R-4 routes.
- Always include `x-publishable-api-key` (`process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`) on Store API requests.
- Support EN/ZH bilingual labels matching the storefront language context.

**Edges and seam**

- Touches `maikede-storefront/src/modules/products/components/product-reviews-qa/index.tsx` (new) and `maikede-storefront/src/modules/products/templates/index.tsx`.
- Seam: Product detail page UI + `tsc --noEmit` + `npm run build` in `maikede-storefront`.

**Run**

- `cd maikede-storefront && npx tsc --noEmit`
- `cd maikede-storefront && npm run build`

**Unknowns**

- If the R-4 backend route returns 401/403 on `POST /store/products/:id/reviews` when unauthenticated or unpurchased, display the server's error message clearly in the UI rather than swallowing it.

## 3. The workflow

1. Read `docs/tasks/phase-b2/r4-backend-contract.md`, `maikede-storefront/src/modules/products/templates/index.tsx`, and `maikede-storefront/src/modules/products/components/product-inquiry/index.tsx`, then restate this task in one line.
2. Create `maikede-storefront/src/modules/products/components/product-reviews-qa/index.tsx` with:
   - Public reviews list + average rating (`GET /store/products/:id/reviews`).
   - Review submission form (`POST /store/products/:id/reviews` with `product_id`, `rating` 1-5, `title`, `content`).
   - Public Q&A list (`GET /store/questions?product_id=:id`).
   - Question submission form (`POST /store/questions` with `product_id`, `question`).
3. Mount `ProductReviewsQa` in `maikede-storefront/src/modules/products/templates/index.tsx`.
4. Run `npx tsc --noEmit` and `npm run build` in `maikede-storefront` to verify 0 errors.
5. Commit with `feat(storefront): integrate R-4 reviews and Q&A on product detail page`.

## 4. The test cases

| Case | Input | Expected | Seam |
| --- | --- | --- | --- |
| 1 | `npx tsc --noEmit` in `maikede-storefront` | Exit code 0 | `tsc` |
| 2 | `npm run build` in `maikede-storefront` | Exit code 0 | `next build` |
