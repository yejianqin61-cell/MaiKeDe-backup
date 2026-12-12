# 多币种销售报表与双角色治理隔离：P4 小结

2026-12-12 · 基线 `cb691c6` · 收尾 `6ea6fc1`

## 1. 交付

**多币种销售对账报表、商家工作台提审及平台治理终审隔离已通过根门禁与十套 Chromium 浏览器回归。** 真实支付账单对账、客户真实证书复验与本地 Docker PostgreSQL 实库复跑仍待外部条件就绪。

| 项目 | 位置 | 变更 | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 多币种销售与退款报表 | `lib/sales-report.ts` 及 `SalesReportsPage` | 新增 | 完成 | 独立核算 USD/EUR 实收与多源退款去重，隔离拆单归属并支持时区周期聚合与超千行分页（`ef862d1`、`6ea6fc1`）。 |
| 商家工作台与商品提审 | `merchant-workspace` 及 `submit-audit` | 新增 | 完成 | 聚合本商家待履约订单与询价概览，联动认证闸门串行提审商品并清理历史驳回字段（`ef862d1`、`6ea6fc1`）。 |
| 平台治理终审与角色矩阵 | `lib/operator-roles.ts` 及 `PlatformGovernancePage` | 新增 | 完成 | 分离商家与平台读写名单，阻断跨商家查表与操作，强制驳回原因不少于 3 字符（`ef862d1`、`6ea6fc1`）。 |
| 原生商品接口与全路由守卫 | `api/middlewares.ts` 及对抗回归 | 修复 | 完成 | 拦截 `metadata: null` 抹除审计状态、未获准直发／批改／CSV 导入与跨商篡改，扫描全量后台路由（`6ea6fc1`）。 |

`npm run check`：五阶段 5/5 通过，`unit:backend` 11/11 套件 192/192 用例，`regression` 100/100 用例。
`npm run check:browser`：Chromium 10/10 套件通过（新增 `sales-reports-admin` 与 `dual-role-governance`）。
`npm run check:db`：PostgreSQL 套件已通过类型检查；当前 shell 待重新登录激活本地 Docker socket。

## 2. 影响

`R-10 销售报表`按币种独立输出定点分值，以商品行真实商家归属覆盖伪造 `order.metadata.merchant_id`，防止多商家拆单泄漏他商营收。
报表解包 `BigNumber` `{ value }`，分页遍历超千条 `refund_intent` 与 `after_sales` 记录去重核算 `unbackedAfterSalesMinor`。
日期筛选严格区分本地时区日历窗口（上限 `+14:00`）与 UTC 瞬时窗口。

`R-17 商家后台`与 `R-18 平台管理后台`按商家、报表与平台名单隔离 403 边界，并统一规范 `SELF_MERCHANT_ID`（`merch_maikede_self`）。
`guardPlatformProductAuditMetadata` 拦截 `metadata: null` 深合并抹除、未审直发或批量上架、跨商改删及非平台 CSV 导入。
全量 `/admin/**` 路由与方法均由文件系统级中间件扫描守护。

## 3. 仍缺什么

- 当前终端会话尚未重新登录激活 `docker` 组权限，真实 PostgreSQL 容器下的端到端 HTTP 套件尚未在当前 shell 复跑。
- `R-10 销售报表`与 `R-16 支付中心`的真实商户账单对账仍待 PayPal 凭证就绪；`R-6 认证字段与上架校验`随商品提审联动的真实证书仍待客户提供。
- 已安装 RBAC 的部署授权模式、远程 CI 与生产多实例压测尚未验证；[需求台账](implementation-status.md)保留实库与外部跳过边界。
