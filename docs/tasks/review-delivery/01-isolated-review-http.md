# 接通隔离评价 HTTP

## 1. 定位

V1 评价与问答 API 可复跑。兑现 RV-1 评价作者和商品可信；数据库唯一和问答审核在后续任务。

## 2. 合同

**先读**

- [实施计划](../../review-delivery-plan.md)：哪些输入与公开字段必须验证？
- [后端约定](../phase-b2/r4-backend-contract.md)：必须保留哪些公开接口？
- [退款 HTTP 夹具](../../../maikede-backend/apps/backend/integration-tests/http/refund-safety.spec.ts)：如何认证而不读取真实凭证？
- [隔离启动器](../../../scripts/isolated-postgres.mjs)：如何复用拥有权验证？
- [现有 CI](../../../.github/workflows/quality.yml)：如何复用 PostgreSQL 镜像？

**已定**：新增 `review-http` 白名单模式；与已有框架套件同样拒绝外部 URL。测试固定路径 `integration-tests/http/review-delivery.spec.ts`。

**边界**：隔离 Medusa HTTP；使用真正的发布 key、客户 JWT、商品和订单。此任务仅处理正向链路上的实现缺陷，不预做唯一约束。

**运行**：根目录 `npm run check:db -- --suite=review-http`、`npm run check`。

**停止条件**：临时库不归测试器所有或商品/订单未持久化时，不运行写入测试。

## 3. 步骤

1. 阅读合同并概括本任务。
2. 先写 HTTP 回归并记录首次失败原因。
3. 调整路由或查询，直到真身份正反例通过。
4. 把运行入口接到现有数据库 CI 作业，并补拒绝非隔离目标的根回归。
5. 跑合同命令并提交。

## 4. 用例

| 输入 | 预期 | 入口 |
| --- | --- | --- |
| 已购客户评 2 分 | 201；公开仅一条，均分 2，标记 1 | Medusa HTTP |
| 游客提交评价 | 401，无写入 | Medusa HTTP |
| 另一客户未购 | 403，无写入 | Medusa HTTP |
| 路径与商品不一致 | 400，无写入 | Medusa HTTP |
| 公开列表 | 作者显示 Verified buyer，未泄漏客户 ID | Medusa HTTP |
| `review-http` 指定外部库 | 非零退出，无数据库连接 | 根门禁 |
