# 商家骨架、履约税费与售后闭环：P2 小结

2026-12-12 · 基线 `b1a71d5` · 收尾 `4e498ce`

## 1. 交付

**多商家自营归属骨架、订单超时与物流签收、美欧分层运费税率表及三态售后闭环已通过根门禁与六套 Chromium 回归。** 真实支付／税务凭证核对与本地 Docker PostgreSQL 实库复跑仍待外部条件就绪。

| 项目 | 位置 | 变更 | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 多商家自营骨架 | `lib/merchant-ownership.ts` 及订阅器 | 新增 | 完成 | 固化 `merch_maikede_self` 幂等回填、`order.placed` 归属、`merchant_groups` 与后台核验接口（`6eb5f68`）。 |
| 未付超时与物流签收 | `unpaid-order-timeout.ts` 及 `orders/[id]` | 新增 | 完成 | 校验 `payment_collections` 并加单笔二次重查锁后取消；提供消毒物流链接与已付签收（`6eb5f68`、`4e498ce`）。 |
| 分层运费与美欧税费 | `shipping-tax-quote.ts` 及估算接口 | 新增 | 完成 | 最小单位算费；覆盖美 50 州+DC 与欧盟 VAT、免税州、`AK/HI` 附加费及 `PR/GU` 422 拒送（`6eb5f68`、`4e498ce`）。 |
| 售后与退货回库闭环 | `modules/after-sales` 及前后台 | 新增 | 完成 | 支持仅退款、退货退款、换货重订；守恒实收净额与件数上限，校验有效仓位回库与失败回滚（`6eb5f68`、`4e498ce`）。 |

`npm run check`：五阶段 5/5 通过，`unit:backend` 9/9 套件 184/184 用例，`regression` 90/90 用例。
`npm run check:browser`：Chromium 6/6 套件通过。
覆盖 `after-sales-admin`、`order-lifecycle`、`product-reviews-qa`、`question-moderation`、`refund-admin`、`site-ops-admin`。
`npm run check:db`：`after-sales` 迁移与 HTTP 契约已通过类型检查；当前 shell 待重新登录激活本地 Docker socket。

## 2. 影响

`R-1 多商家数据骨架`用 `backfill-self-merchant.ts` 与 `order.placed` 订阅器把商品与订单统一归入 `merch_maikede_self`。
数据层输出可按商家拆分的 `merchant_groups`，并由受保护路由 `GET /admin/merchants/ownership` 供运营核查归属完整性。

`R-7 订单全流程`补齐未付超时清扫（`cancel-unpaid-orders.ts`）与消毒物流追踪（`GET /store/orders/:id/tracking`）。
签收接口（`POST /store/orders/:id/confirm-delivery`）仅允许已付订单确认收货。

`R-8 运费与销售税`在 `POST /store/shipping-tax/estimate` 校验币种与地区配对，执行大陆包邮门槛、`AK/HI` 附加费与免税州（`OR/DE/NH/MT/AK`）。
税表同时区分运费计税州（`TX/NY/WA`）与免计州（`CA/FL`），并对不可达属地（`PR/GU`）返回 `422`。

`R-9 售后`在前台 `OrderLifecyclePanel` 与后台 `AfterSalesPage` 贯通 `refund_only`、`return_refund`、`exchange_rebook` 三类工单与 UUID 幂等。
流转层扣减独立退款后守恒实收净额与行件数（阻断全额退款叠加免费换货），并校验已结算 `refund_intent_id` 订单支付归属与同买家唯一 `replacement_order_id`。
实物退货必须核实有效履约仓位后才单次执行入库回补，中途失败立即回滚。

## 3. 仍缺什么

- 当前终端会话尚未重新登录激活 `docker` 组权限，`after-sales` 数据库迁移、商家归属回填与超时清扫尚未在当前 shell 跑真实 PostgreSQL 容器。
- `R-7 订单全流程`、`R-8 运费与销售税`、`R-9 售后`与 `R-16 支付中心`的真实商户扣款、原路退款及生产税务服务仍待外部凭证就绪后核对账单。
- 已安装 RBAC 的部署授权模式与远程 CI 尚未验证；[需求台账](implementation-status.md)保留实库与外部凭证边界，不把跳过项标为通过。
