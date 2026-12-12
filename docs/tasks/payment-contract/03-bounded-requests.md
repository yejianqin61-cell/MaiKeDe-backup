# 请求有截止时间且携带稳定幂等键

## 1. 任务处于哪里？

支付契约阶段必须让不确定网络结果失败关闭，而不是重放成多笔付款。
本任务落实 PC-3 请求有界且重试不重复付款；前置是金额与捕获任务已提交，完成后做整段独立审查。
边界是 provider 与 HTTP 客户端，不宣称上层新建会话、不同退款请求或多实例重试已经全局去重。

## 2. 开发者需要知道什么？

**先读**
- [阶段计划](../../payment-contract-plan.md) — 截止时间、并发与不自动重试的约定是什么？
- [HTTP 客户端](../../../maikede-backend/apps/backend/src/modules/paypal/paypal-client.ts) — OAuth、响应体与写请求在哪个入口处理？
- [provider 参数](../../../maikede-backend/apps/backend/src/modules/paypal/types.ts) — 测试如何注入 HTTP 实现？
- [provider](../../../maikede-backend/apps/backend/src/modules/paypal/service.ts) — context 幂等键在哪些入口可用？
- 安装版 `@medusajs/payment/dist/services/payment-module.js:158–166,242–245,413–420,600–606` — 会话、捕获与退款业务键来自哪里？

**已确定**
- 默认请求截止为 10000 ms，可用 request_timeout_ms 配成 10–60000 的整数；覆盖 fetch 与响应体读取，超时 abort 并拒绝。
- 创建与退款要求 context.idempotency_key；捕获按订单 ID 稳定；按动作和业务键摘要生成最多 38 字符的 PayPal-Request-Id。
- 不自动重放业务请求；不同退款键不得混用，不用金额去重。异常只保留固定消息和 HTTP 状态，不保留上游响应体或动态资源路径，防止框架日志记录支付资料。
- 并发 OAuth 共用单个在途请求；失败后允许重试；缓存时长不超过服务端 expires_in。PATCH 204 后读取订单再返回数据。

**范围与入口**
- 仅 PayPal provider、客户端、options 和现有单测；测试公共方法，替身只位于 HTTP 与时间边界。

**运行**
- `npm --prefix maikede-backend/apps/backend run test:unit -- --runTestsByPath src/modules/paypal/__tests__/paypal-payment-provider.unit.spec.ts`
- `npm run check`，结束后 `npm run check:build`

**未知与停止条件**
- 若上层重试生成新业务键，记录未覆盖的语义，不改为金额去重；若第三方保证无法本地证明，不宣称已验证。

## 3. 工作流程

1. 阅读第二部分，用一句话重述本任务。
2. 写创建请求必须携带稳定请求键的失败测试，运行并单独提交。
3. 贯通业务键，验证缺键零请求和不同退款键不相同。
4. 逐项先红后绿实现总请求截止与失败关闭，不自动重放 POST。
5. 用并发 HTTP 替身验证单 OAuth 在途、失败恢复与短效 token；覆盖 PATCH 204。
6. 执行公共门禁与构建，接受独立审查后提交修复；不新增代码注释。

## 4. 测试用例

| 场景 | 输入 | 预期 | 入口 |
| --- | --- | --- | --- |
| 稳定请求键 | 同创建键重复；授权与后台捕获同订单 | 各自逻辑操作请求键稳定，捕获键相同 | initiatePayment、authorizePayment、capturePayment |
| 退款分离 | 同 capture，两个不同退款业务键 | Request-Id 不同；同业务键重试相同 | refundPayment |
| 缺键 | 创建或退款无业务键 | 拒绝，零 HTTP 请求 | initiatePayment、refundPayment |
| 悬挂与响应丢失 | fetch 或 body.text 不结束、网络拒绝 | 截止后失败、abort；不自动重发写请求 | provider 与客户端公开方法 |
| 并发 OAuth | 10 个并发调用、首次 token 失败、短有效期 | 每批一个在途 token；失败可重试；不越期缓存 | initiatePayment、getOrder |
| 空 PATCH 响应 | 204 无 body，随后 GET 返回订单 | 继续核对并返回订单，不解引用 null | updatePayment |
| 失败隐私 | 5xx body 含测试 token 和客户资料 | 异常序列化与消息不含原文或资源 ID | PayPalRestClient.getOrder |
