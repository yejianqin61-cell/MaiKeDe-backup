# 一期非外部凭证全路线交付与移交：P0–P5 总小结

2026-12-12 · 路线基线 `6d65574`（P5 生产移交阶段基线 `83485ca`） · 收尾 `807c575`

## 1. 交付

**一期 19 项需求的非外部凭证功能、双端离线生产构建、高并发守恒压测及签名灾备演练已全部通过。** 对外放量仅待甲方移交外部凭证，并在当前 Ubuntu 会话重新登录后复跑本地 Docker PostgreSQL 套件。

| 项目 | 位置 | 变更 | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| P0 媒体基座与 P1 内容目录 | `review-media`、`site-ops` 及目录检索 | 新增 | 完成 | 贯通双语搜索、XLSX 解码限额、短效签名媒体同源代理、问答审核与 UTC 排期运营位（`e3a7dcd`、`e6ecf79`）。 |
| P2 商家履约、税费与售后 | `merchant-ownership`、`shipping-tax` 及 `after-sales` | 新增 | 完成 | 贯通自营归属回填、二次重查超时清扫、美欧分值运费税表及净额守恒退换货入库（`4e498ce`）。 |
| P3 会员资料、画像与优惠券 | `member-marketing`、`customer-tags` 及 `coupon-engine` | 新增 | 完成 | 阻断原生接口篡改标签，交付零宽安全 CSV 导出、普通／企业询价分流与双锁核销退款分摊（`8613f04`）。 |
| P4 拆单报表与双角色治理 | `sales-report.ts`、`operator-roles.ts` 及 `middlewares.ts` | 新增 | 完成 | 独立对账多币种实收与去重退款，隔离商家提审与平台终审，扫描守护全量 `/admin/**` 路由（`6ea6fc1`）。 |
| P5 分布式 Redis 与离线构建 | `medusa-config.ts` 及动态目录页静态参数 | 修改 | 完成 | `MAIKEDE_ENABLE_REDIS=true` 遇畸形地址快速失败；`medusa build` 与 `next build` 无实库可复现（`26932e2`、`807c575`）。 |
| P5 准入、压测、灾备与移交手册 | `scripts/*` 及[部署移交手册](../production-deployment-and-handover.md) | 新增 | 完成 | 交付职责分离准入脚本、5 组并发守恒压测、SHA-256 防篡改备份恢复演练与移交 SOP（`26932e2`、`807c575`）。 |

`npm run check:build`：七阶段 7/7 通过（`QUALITY_BASE_REF=6d65574` 新增 0 注释、`medusa build` 与 `next build` 通过）。
`npm run check`：`unit:backend` 11/11 套件 192/192 用例，`regression` 108/108 质量与对抗用例。
`npm run check:browser`：Chromium 10/10 无头浏览器套件通过。
`npm run check:stress` 与 `npm run check:backup-drill`：并发压测 5/5 通过，签名备份防篡改与隔离 `pg_restore` 零分差演练 5/5 通过。

## 2. 影响

统一门禁现覆盖从 `R-1 多商家数据骨架`到 `R-19 部署、回归与移交`的全部非凭证边界。
每次运行 `npm run check:build` 自动锁定 0 新增注释、双端类型安全、192 条后端单测、108 条对抗与契约回归，以及无在线数据库依赖的前后端与 Admin 生产构建。

`scripts/stress-invariants.mjs` 与 `scripts/backup-restore-drill.mjs` 将高并发资金／库存／优惠券／超时扫单守恒及 SHA-256 签名逻辑备份恢复纳入一键 CLI 门禁。
`scripts/verify-production-readiness.mjs` 自动校验密钥强度、职责分离、Redis TLS 与 IPv6／云元数据地址拦截。
[生产部署与移交手册](../production-deployment-and-handover.md)已将发布、回滚与准入固化为可执行清单。

## 3. 仍缺什么

- `C-1 PayPal 商户应用凭证`：缺 Sandbox 与 Live 密钥，真实扣款、受管 `refund-intents` 原路退款及 `R-10 销售报表`／`R-16 支付中心`账单核对尚未运行。
- `C-2 生产域名、TLS 证书与 CDN 规则`：缺正式域名解析与 HTTPS，跨域白名单及 `/api/review-media/*` 私有图片流防 CDN 缓存尚未做线上复验。
- `C-3 真实双语商品表与合规证书扫描件`：缺首批 SKU 表格与证书真件，`R-3 商品目录与批量维护`及 `R-6 认证字段与上架校验`尚未用生产主数据走完提审上架。
- `C-4 生产 Publishable API Key`：缺绑定国际站销售渠道的正式公钥，`/us` 与 `/de` 线上目录税费试算及 `--mode=go-live` 放量准入尚未执行。
- 本地会话 `docker` 组未激活：当前 shell 尚未重登刷新组权限，`npm run check:db` 隔离 PostgreSQL 套件仍待重登复跑；见[需求台账](implementation-status.md)。
