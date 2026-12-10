# 首次退款执行与只读对账

## 1. 任务处于哪里？

本任务落实 RS-4 安全执行与对账：unknown 不再发退款 POST。
前置是授权和持久账本；后台页面依赖这些受保护的意图接口。
只用隔离支付数据和 HTTP 替身，不触发真实渠道资金。

## 2. 开发者需要知道什么？

**先读**
- [阶段计划](../../refund-safety-plan.md) — unknown、旧交易和对账有哪些限制？
- [账本简报](03-durable-intents.md) — claim 和 finish 提供什么事务保证？
- [授权简报](02-authorized-dispatch.md) — 固定能力怎样进入 provider？
- 安装版 `@medusajs/core-flows/dist/payment/workflows/refund-payment.js` — 为什么全退重放必须先查自己的意图？
- 安装版 `@medusajs/payment/dist/services/payment-module.js:439–608` — 成功、失败和原生重放怎样记账？

**已确定**
- 新 Admin 接口 prepare/list/read/execute/cancel/reconcile 只取登录用户，创建体只接受 payment_id、UUID业务键、金额和有界说明；捕获、币种与余额从 payment 读取。
- 只允许策略 1 的已核实 PayPal 捕获；prepare 用服务器快照，execute 首次 claim 后签固定键并运行原生 refundPaymentWorkflow。完成重放先返回旧意图。
- 任何派发异常变 unknown 并保持 active；不自动重试 POST。已存在且同键同额的原生 SUCCEEDED 可恢复本地完成，不再次调用原生退款。
- 首次 POST 写 invoice_id=意图ID 并请求 return=representation；GET 对账必须匹配该引用、退款ID、COMPLETED、金额币种和 up 捕获。活跃 dispatching 只读本地账；5分钟 lease 到期或 unknown 才允许 GET，不接受无意图引用的外部人工退款。

**范围与入口**
- 自有工作流、Admin 意图路由、PayPal 固定路径 getRefund；测试私有 HTTP 和现有 provider，不修改框架或访问任意链接。

**运行**
- `npm run check:db -- --suite=http`
- `npm run check`，然后 `npm run check:build`。

**未知与停止条件**
- 原生余额或 pending 恢复阻止记账时保持 unknown 并返回可读状态，不换键；没有真实退款 ID 时不猜测未退款。

## 3. 工作流程

1. 阅读第二部分并重述任务。
2. 先写未登录、客户端改余额和重复 execute 的失败测试，运行后提交。
3. 实现服务器快照、意图路由和首次派发工作流。
4. 逐项先红后绿覆盖超时、进程丢失、原生成功回读和同键全额重放。
5. 实现固定 GET 对账与保留映射；验证失败时不释放额度、不访问响应链接、不发 POST。
6. 运行隔离 HTTP、类型、公共构建门禁并提交；禁止代码注释。

## 4. 测试用例

| 场景 | 输入 | 预期 | 入口 |
| --- | --- | --- | --- |
| 身份与伪造 | 无登录或 body 填 captured_amount | 401/拒绝额外字段，零资金请求 | Admin prepare |
| 重放 | 同意图 execute 两次 | 一次 POST；完成后直接返回同结果 | execute |
| 响应丢失 | 替身已退款、响应断开 | unknown 保持占额，新键拒绝 | execute、prepare |
| 进程丢失 | 原生已成功，意图尚 dispatching | 恢复同意图完成，零新 POST | execute/reconcile |
| GET 对账 | 同 capture 的 5.00 已完成退款 | 核对后原键记账，不再退款 POST | reconcile、provider |
| 错证据 | 错金额、币种、父捕获、意图引用、ID或重复绑定 | 拒绝且不释放 unknown | reconcile |
| 尚在飞 | dispatching 未到5分钟lease | 只读原生成功，不外部对账 | reconcile |
