# 扣款证据与金额一致才成功

## 1. 任务处于哪里？

支付契约阶段要避免少扣款或缺捕获证据仍生成成功订单。
本任务落实 PC-2 只承认可核对的扣款；从金额任务的修复提交开始，传输任务等待本任务结束。
只改离线支付状态契约；不实现 Webhook，也不迁移旧会话。

## 2. 开发者需要知道什么？

**先读**
- [阶段计划](../../payment-contract-plan.md) — 旧会话和成功状态的约定是什么？
- [provider](../../../maikede-backend/apps/backend/src/modules/paypal/service.ts) — 什么条件现在被当作成功？
- [HTTP 响应类型](../../../maikede-backend/apps/backend/src/modules/paypal/paypal-client.ts) — 捕获金额怎样表达？
- [既有单测](../../../maikede-backend/apps/backend/src/modules/paypal/__tests__/paypal-payment-provider.unit.spec.ts) — 哪些旧夹具缺金额或仅有父状态？
- 安装版 `@medusajs/payment/dist/services/payment-module.js:242–311,452–470` — captured 与退款返回怎样影响本地记账？

**已确定**
- 写操作与状态查询要求版本 2 的正数主金额和 USD/EUR；旧会话拒绝。初始会话显式清除捕获、退款和批准链接保留字段，防止上游合并客户 data 后继承伪值。
- 只接受单 purchase unit、单 COMPLETED capture；订单 ID、unit/capture 金额与币种都匹配服务端会话才返回 captured。
- 仅 APPROVED 的查询返回 pending；缺失或无效捕获不得继承 previous.capture_id，也不得覆盖服务端预期金额。
- 退款只有非空 ID、COMPLETED 且响应金额币种匹配本次请求才成功；捕获后取消必须拒绝并提示走退款；依据阶段计划及安装版记账行为。

**范围与入口**
- 仅既有 provider 公开方法、响应类型与原单测；HTTP 替身是唯一替换边界。

**运行**
- `npm --prefix maikede-backend/apps/backend run test:unit -- --runTestsByPath src/modules/paypal/__tests__/paypal-payment-provider.unit.spec.ts`
- `node maikede-backend/node_modules/typescript/bin/tsc --project maikede-backend/apps/backend/tsconfig.json --noEmit --pretty false`

**未知与停止条件**
- 若发现真实捕获无法包含必要字段，停止回交规划；不得放宽为只检查订单父状态。

## 3. 工作流程

1. 阅读第二部分，用一句话重述本任务。
2. 用 COMPLETED 但没有 capture 的响应写失败测试，运行并单独提交。
3. 按已确定条件验证捕获，成功返回 captured，失败不留下旧捕获引用。
4. 逐项加入错订单、错币种、少金额、缺状态和旧缩放会话；每项先红后绿。
5. 验证已完成订单只查询、不再次扣款；检查失败退款响应和已扣款取消请求。
6. 运行本任务命令及根 `npm run check`，提交修复；不新增代码注释。

## 4. 测试用例

| 场景 | 输入 | 预期 | 入口 |
| --- | --- | --- | --- |
| 完整扣款 | 版本 2、19.99 USD；远端单捕获同金额 COMPLETED | captured 且保存 capture ID | authorizePayment |
| 不完整扣款 | 父 COMPLETED；缺 ID、状态或金额 | authorize 返回 error；capture 必须抛错；无成功捕获引用 | authorizePayment、capturePayment |
| 不一致 | 错订单、EUR、0.20 或多个捕获 | 不返回成功 | authorizePayment、getPaymentStatus |
| 旧会话 | 缺版本且 amount=0.20 | 拒绝继续交易，要求重建或核对 | 所有资金写入口 |
| 重读与退款 | 真实完成重读；退款 PENDING/无 ID/错金额 | 重读不重复扣款；不匹配退款不记完成 | authorizePayment、refundPayment |
| 初始保留字段 | 客户 data 提供伪捕获、退款和 approve_url | provider 返回 null、false、空列表以覆盖伪值 | initiatePayment |
| 仅批准与取消 | APPROVED；已捕获后请求取消 | pending；取消拒绝并走退款 | getPaymentStatus、cancelPayment |
