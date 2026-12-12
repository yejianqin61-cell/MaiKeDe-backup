# 交付问答审核接口

## 1. 定位

V1 评价与问答 API 可复跑。兑现 RV-3 发布答复不公开作者；使用已有隔离 HTTP 入口。

## 2. 合同

**先读**

- [实施计划](../../review-delivery-plan.md)：何时公开问题？
- [问答工作流](../../../maikede-backend/apps/backend/src/workflows/question.ts)：状态和关联在哪里写入？
- [公开查询](../../../maikede-backend/apps/backend/src/lib/review-store.ts)：公开列表如何投影？
- [退款管理路由](../../../maikede-backend/apps/backend/src/api/admin/refund-intents)：怎样组合真实权限校验？

**已定**：新问题默认 pending；已有公开数据不改。管理读取待审队列并答复或隐藏。只有发布状态对公众可见。

**已定**：管理入口要求用户 session 或 bearer。挂载在 `/admin/product-questions`；已有 RBAC 时使用 `product:read` 和 `product:update`。

**已定**：Medusa 未安装 RBAC 时会放行原生 `authorize`。此时读取和写入分别查服务器 `QUESTION_MODERATOR_READ_IDS`、`QUESTION_MODERATOR_WRITE_IDS`。只信已认证用户 ID；未配置或不匹配则拒绝。

**边界**：隔离 Medusa HTTP。不实现 Admin 或顾客页面；答复用现有文本限制，列表默认 20、最大 50。

**运行**：`npm run check:db -- --suite=review-http`、`npm run check`。

**停止条件**：RBAC 不可验证或公开响应仍包含提问者信息时，不记为通过。

## 3. 步骤

1. 阅读合同并概括本任务。
2. 写首次提交和管理越权的红测并提交。
3. 实现待审、管理读取、答复发布与隐藏。
4. 验证公开投影及两种管理权限结果。
5. 跑合同命令并提交。

## 4. 用例

| 输入 | 预期 | 入口 |
| --- | --- | --- |
| 顾客或游客提问 | 201，pending，公开列表无此问题 | Medusa HTTP |
| 匿名发起管理写入 | 401 | Medusa HTTP |
| 无相应权限的管理身份写入 | 403 | Medusa HTTP |
| 管理员提交有效答复 | 公开问答显示文本，不显示提问者 ID | Medusa HTTP |
| 管理员隐藏已答问题 | 公开问答不再显示该条 | Medusa HTTP |
}
