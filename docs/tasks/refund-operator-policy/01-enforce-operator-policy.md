# 拒绝无权限的受管退款请求

## 1. 定位

P1 退款后台默认拒绝越权；兑现 RP-1 管理读写按授权分离。先于页面错误处理。

## 2. 合同

**先读**

- [最小权限计划](../../refund-operator-policy-plan.md)：哪些入口必须分权？
- [全局中间件](../../../maikede-backend/apps/backend/src/api/middlewares.ts)：哪些退款路由读写？
- [问答权限](../../../maikede-backend/apps/backend/src/api/admin/product-questions/permission.ts)：如何区分两种部署？
- [退款 HTTP 套件](../../../maikede-backend/apps/backend/integration-tests/http/refund-safety.spec.ts)：如何验证权限、预留和网关调用？

**已定**：授权封装移到共用 `src/api/auth/operator-policy.ts`。已装 RBAC 用现有策略：读 `refund:read`，写 `refund:create` 加 `order:update`。

**已定**：未装 RBAC 匹配 `REFUND_OPERATOR_READ_IDS` 或 `REFUND_OPERATOR_WRITE_IDS` 的逗号分隔用户 ID；权限独立。保留问答配置名与策略。

**边界**：受管退款和问答 HTTP；不修改账本、原生退款拒绝或签名。拒绝发生在请求体解析和业务查找前。

**运行**：`npm run check:db -- --suite=http`、`npm run check:db -- --suite=review-http`，再运行 `npm run check`。

**停止条件**：未获权限仍调用网关、增加意图或泄露数据时不交付。只有真实安装的 RBAC 环境能验许可证分支。

## 3. 步骤

1. 阅读合同并重述任务。
2. 在隔离 HTTP 重现未授权用户读取或写入，提交红测。
3. 接入共用权限封装和退款读写名单。
4. 验证无配置、只读、仅写、冒充和已授权操作。
5. 复跑合同命令并提交。

## 4. 用例

| 输入 | 预期 | 入口 |
| --- | --- | --- |
| 未登录进入退款 | 401 | 退款 HTTP |
| 已登录但名单为空 | 全部受管读写 403 | 退款 HTTP |
| 只读用户提交任一动作 | 403；无网关调用或账本变动 | 退款 HTTP |
| 仅写用户查详情 | 403 | 退款 HTTP |
| 同时具备读写权限 | 准备、读取和执行保持成功 | 退款 HTTP |
| 问答按原读写名单操作 | 行为不变 | 评价 HTTP |
