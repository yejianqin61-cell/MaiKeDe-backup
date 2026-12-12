# 退款授权与危险入口门禁

## 1. 任务处于哪里？

本任务落实 RS-2 最终授权，防止未预留意图从原生入口退款。
从隔离工具提交开始；账本和专用工作流稍后签发能力，当前可先拒绝所有无效能力。
不修改 node_modules，不把签名当作持久预留或全局抗重放。

## 2. 开发者需要知道什么？

**先读**
- [阶段计划](../../refund-safety-plan.md) — 能力绑定、截止和原生入口的限制是什么？
- [PayPal provider](../../../maikede-backend/apps/backend/src/modules/paypal/service.ts) — 验证必须在哪些 HTTP 调用前发生？
- [现有中间件](../../../maikede-backend/apps/backend/src/api/middlewares.ts) — 怎样接入 Admin 拦截？
- 安装版 `@medusajs/payment/dist/services/payment-module.js:600–606` — 为什么能力放在 idempotency_key？
- 安装版取消流程和通用工作流运行路由 — 哪些路径可能绕过原生退款表单？

**已确定**
- 新增共享 lib/refund-authorization.ts：signRefundAuthorization、verifyRefundAuthorization、assertRefundGuardSecret；HMAC-SHA256，REFUND_GUARD_SECRET为32–4096个UTF-8字节，绑定意图、捕获、规范金额、币种、环境和截止。
- key为 rf1.意图ID.截止毫秒.HMAChex64，最多255字符；意图ID为rfi_加1–80位字母数字下划线短横线；HMAC输入JSON数组按[maikede-refund-v1,intent,capture,amount,currency,environment,expires]固定。5分钟窗口，常量时间验签。
- 初始化覆盖 refund_policy_version=1、refund_references={}、refund_reconciliation={}；退款必须为策略 1 的已核实捕获；已核实 GET 对账映射只能走读取分支。
- 原生退款 POST 拒绝；有未退 PayPal 实扣的订单取消拒绝；通用 workflow-executions 写入口拒绝。其余登录和原生读取行为保留。

**范围与入口**
- 仅授权工具、PayPal 适配与配置、Admin 中间件及其测试；测试公开 provider 与请求门禁，不修改框架。

**运行**
- `npm --prefix maikede-backend/apps/backend run test:unit`
- `npm run check`

**未知与停止条件**
- 若原生路径会吞错误，必须在该入口先拒绝，不能仅依赖 provider；若不能保证签名小于 256 字符，回交规划。

## 3. 工作流程

1. 阅读第二部分并重述任务。
2. 为普通键可退款与原生危险入口未阻止写红测，运行并提交。
3. 实现固定签名和 provider 最终验证，逐项先红后绿覆盖篡改和过期。
4. 显式覆盖新保留字段，并保持旧金额、状态和错误隐私的回归。
5. 实现中间件拦截；捕获取消前计算已退金额，字段不明时失败关闭。
6. 运行单测、公共门禁和构建，接受独立审查后提交；禁止代码注释。

## 4. 测试用例

| 场景 | 输入 | 预期 | 入口 |
| --- | --- | --- | --- |
| 无能力 | 普通 UUID 或伪签名 | 拒绝，零 HTTP | refundPayment |
| 篡改 | 改金额、捕获、环境或截止 | 拒绝 | 验签与 provider |
| 初始覆盖 | 客户伪造两个映射和 policy | 新会话返回服务器字段 | initiatePayment |
| 缺密钥 | 新 PayPal 下单或 APPROVED 捕获 | 拒绝，不向网关写入 | provider |
| 危险入口 | 原生退款、未退 PayPal 取消、通用工作流写 | 拒绝；读取入口不受影响 | 中间件 |
| 固定身份 | 同意图参数重复签名 | 相同 transport key，长度不超过 255 | 授权工具 |
