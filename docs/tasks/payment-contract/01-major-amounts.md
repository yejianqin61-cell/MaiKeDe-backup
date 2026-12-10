# 主货币金额不缩小

## 1. 任务处于哪里？

支付契约阶段的目标是让 19.99 的支付和 5.00 的退款保持金额一致。
本任务落实 PC-1 金额保持主货币单位；前置是 `e28e04e` 门禁通过，下一项依赖新会话金额版本。
边界是离线 provider 单测，不连接支付平台、不改数据库。

## 2. 开发者需要知道什么？

**先读**
- [阶段计划](../../payment-contract-plan.md) — 金额、币种与旧会话如何处理？
- [provider](../../../maikede-backend/apps/backend/src/modules/paypal/service.ts) — 哪三个出口错误地缩小金额？
- [现有单测](../../../maikede-backend/apps/backend/src/modules/paypal/__tests__/paypal-payment-provider.unit.spec.ts) — 替身怎样记录实际请求体？
- 安装版 `@medusajs/payment/dist/services/payment-module.js:153–166,600–606` — provider 接收的金额如何传入？

**已确定**
- Medusa 主单位直接格式化，不除以 100；依据阶段计划的安装版调用链。
- 只接受 USD、EUR；严格正数、有限值、最多两位有效小数；拒绝隐式舍入，依据阶段计划。
- 保留现有格式化导出入口；新会话写 `contract_version: 2`，金额和币种由 provider 自己生成，不展开客户端数据。

**范围与入口**
- 仅 PayPal provider 与原单测；使用既有公开方法和 HTTP 替身，不替换内部模块。

**运行**
- `npm --prefix maikede-backend/apps/backend run test:unit -- --runTestsByPath src/modules/paypal/__tests__/paypal-payment-provider.unit.spec.ts`
- `node maikede-backend/node_modules/typescript/bin/tsc --project maikede-backend/apps/backend/tsconfig.json --noEmit --pretty false`

**未知与停止条件**
- 若安装版金额链与计划不符，停止回交规划，不按旧单测猜单位；真实渠道验证保留外部跳过。

## 3. 工作流程

1. 阅读第二部分，用一句话重述本任务。
2. 先以 19.99 创建请求断言复现缩小金额，运行并单独提交失败测试。
3. 用精确十进制格式化消除缩放并验证新会话版本。
4. 逐项补数字、字符串、raw value、更新和退款用例，分别先红后绿；旧分单位夹具改成同一已知主金额。
5. 对非法金额和币种断言零 HTTP 请求。
6. 运行本任务命令与根 `npm run check`，提交修复；不新增代码注释。

## 4. 测试用例

| 场景 | 输入 | 预期 | 入口 |
| --- | --- | --- | --- |
| 创建 | 19.99 USD | 请求 value 为 `19.99`，会话版本为 2 | initiatePayment |
| 精确输入 | `19.99` 或 raw value `19.990000` | 请求 value 为 `19.99` | initiatePayment |
| 更新与退款 | 更新 12.34 EUR；退款 5 USD | value 为 `12.34`、`5.00` | updatePayment、refundPayment |
| 非法金额 | 0、负数、NaN、Infinity、19.999 | 拒绝且不发 HTTP 请求 | 三个金额出口 |
| 未启用币种 | JPY 或缺币种 | 拒绝且不发 HTTP 请求 | initiatePayment |
