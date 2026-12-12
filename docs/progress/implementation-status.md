# 一期商城需求状态台账

2026-12-12 · V12 · 工作台账 · 历史基线：2026-12-06 / `d0d814d`

**当前：**一期 19 项需求的非外部凭证功能、双端离线生产构建（7/7）、10 套 Chromium 回归、并发守恒压测（5/5）及签名灾备演练（5/5）已在 `807c575` 闭环；对外放量待甲方移交外部凭证（PayPal、生产域名／TLS、真实商品表与证书、生产 Publishable Key），本地 Docker 实库套件待当前会话重登后复跑。

范围和验收标准沿用[一期交付排期](../phase-one-delivery-plan.md#2-逐项设计与验收)。执行顺序及外部跳过口径见[实施路线](implementation-plan.md)。

- 实现：骨架、部分、核心已接通、未证实。此列只描述能从资料确认的能力。
- 历史验收：历史通过、部分通过、待验证、待交付。历史结果不自动沿用到新版本。
- 当轮证据：无、通过、失败、未运行、外部跳过。附版本、命令和结果；未运行不是失败，外部跳过不是通过。
- 外部跳过：仅列凭证或证书依赖，不把整个需求从验收中移除。`—` 表示无记录。

| ID | 需求 | 实现 | 历史验收 | 当轮证据 | 外部跳过与复验 |
| --- | --- | --- | --- | --- | --- |
| R-1 | 多商家数据骨架 | 部分：[自营归属回填、拆单组与核验接口](commerce-loop-summary.md) | 待验证 | `4e498ce` 单测与对抗回归通过；当轮实库回填待重登跑库 | — |
| R-2 | 国际站双语顾客端 | 部分：双语首页、详情、搜索与结算骨架 | 部分通过：[本地浏览器](../tasks/phase-a/acceptance.md#2-运行命令与结果) | `e6ecf79` [双语搜索与分页钳制](b2-content-summary.md)回归通过；整站实库未跑 | — |
| R-3 | 商品目录与批量维护 | 部分：目录、检索、渠道与 XLSX 加固 | 部分通过：[目录](../tasks/phase-b1/acceptance.md)、[表格](../tasks/phase-b2/excel-import-acceptance.md) | `e6ecf79` [XLSX 与渠道](b2-content-summary.md)通过 | 真实商品表待提供后复验 |
| R-4 | 评价与问答 | 核心已接通：[API](review-api-summary.md)与[前后台页](b2-content-summary.md) | 待交付 | `e6ecf79` 单测、回归与浏览器 2/2 通过；`cc5ca04` 隔离 8/8；当轮实库待重登，RBAC 未验 | — |
| R-5 | 定制询价 | 核心已接通：提交、报价和查看 | 历史通过：[同单连续流程](../tasks/phase-b2/r5-inquiry-continuous-pass-2026-12-01.md) | 无 | — |
| R-6 | 认证字段与上架校验 | 部分：规则与后端发布闸门 | 部分通过：[Admin API](../tasks/phase-b2/r6-recheck-2026-12-01.md) | 无 | 真实商品证书待提供；用虚构证书验正反例，得到真件后复验 |
| R-7 | 订单全流程 | 核心已接通：[超时取消、追踪与签收](commerce-loop-summary.md) | 部分通过：[手动订单](../tasks/phase-a/acceptance.md#3-订单证据admin-实测) | `4e498ce` 单测、回归与 `order-lifecycle` 浏览器通过；实库待重登 | 真实付款核对随支付中心复验 |
| R-8 | 运费与销售税 | 部分：[分层运费与美欧税率表](commerce-loop-summary.md) | 部分通过：[测试结算](../tasks/phase-a/acceptance.md) | `4e498ce` 分值算费、免税州与 `PR/GU` 422 拒送通过 | 生产税务若缺凭证，配置后复验 |
| R-9 | 售后 | 核心已接通：[受管退款](refund-operator-summary.md)与[退换货闭环](commerce-loop-summary.md) | 待交付 | `4e498ce` 净额守恒、仓位回库与前后台浏览器通过；实库待重登 | 真实退款随支付中心复验 |
| R-10 | 销售报表 | 核心已接通：[多币种拆单对账、退款去重与时区聚合](admin-operations-summary.md) | 待交付 | `6ea6fc1` 单测、回归与 `sales-reports-admin` 浏览器通过；实库待重登 | 真实账单核对随支付中心凭证复验 |
| R-11 | 会员账号与注册资料 | 核心已接通：[必填资料策略与原生 metadata 防护](member-marketing-summary.md) | 待交付 | `8613f04` 单测、回归与 `member-experience` 浏览器通过；实库待重登 | 已确认的外部登录渠道若缺凭证，就绪后复验 |
| R-12 | 用户画像与标签 | 核心已接通：[自动打标、三权名单与 CSV 导出](member-marketing-summary.md) | 待交付 | `8613f04` 单测、零宽公式防护回归与后台浏览器通过；实库待重登 | — |
| R-13 | 画像推荐与询价入口 | 核心已接通：[普通／企业分流与缓存隔离](member-marketing-summary.md) | 待交付 | `8613f04` 单测、回归与前后台 Chromium 2/2 通过；实库待重登 | — |
| R-14 | 站内运营位 | 部分：[UTC 排期模块、Admin 与首页分类展示](b2-content-summary.md) | 待交付 | `e6ecf79` 单测、回归与 `site-ops-admin` 浏览器通过；实库迁移待重登跑库，RBAC 未验 | — |
| R-15 | 基础优惠券 | 核心已接通：[券规则、双锁核销与按比例退还](member-marketing-summary.md) | 待交付 | `8613f04` 20 并发单测、竞态补偿回归与浏览器通过；实库待重登 | 真实付款与退款联动随支付中心凭证复验 |
| R-16 | 支付中心 | 部分：PayPal 金额、扣款核对、传输 | 部分通过：[未实付](../tasks/phase-a/acceptance.md#6-遗留项) | [离线契约通过](payment-contract-summary.md) | 缺凭证：真实扣款、原路退款跳过；就绪后与账单核对 |
| R-17 | 商家后台 | 核心已接通：[商家概览、查单报价与商品提审隔离](admin-operations-summary.md) | 部分通过：手动订单可查、询价可报价 | `6ea6fc1` 单测、绕过防护回归与双角色浏览器通过；实库待重登 | — |
| R-18 | 平台管理后台 | 核心已接通：[双角色矩阵、商品终审与全路由守卫](admin-operations-summary.md) | 待交付 | `6ea6fc1` 全路由守卫扫描与 `dual-role-governance` 浏览器通过；RBAC 未验 | — |
| R-19 | 部署、回归与移交 | 核心已接通：[Redis、双端构建、压测灾备与移交手册](phase-one-handover-summary.md) | 待交付 | `807c575` `check:build` 7/7、压测 5/5、灾备 5/5 与 `pre-handover` 准入通过 | 生产云、域名／TLS／CDN 与甲方密钥待移交；就绪后跑 `go-live` |

## 门禁证据

2026-12-12 · [一期非外部凭证全路线交付与移交 P5](phase-one-handover-summary.md) `807c575`：`npm run check:build` 7/7 通过（`QUALITY_BASE_REF=6d65574` 0 注释、双端生产构建）。
`unit:backend` 11/11 套件 192/192 通过；`regression` 108/108 通过；`npm run check:browser` Chromium 10/10 通过。
`npm run check:stress` 并发守恒压测 5/5 通过；`npm run check:backup-drill` 签名防篡改与隔离 `pg_restore` 演练 5/5 通过；`check:readiness -- --mode=pre-handover` 通过。
`npm run check:db` 隔离 PostgreSQL HTTP 套件已完成类型检查，待当前 Ubuntu 登录会话重新登录激活 `docker` 组权限后复跑。

2026-12-12 · [多币种销售报表与双角色治理隔离 P4](admin-operations-summary.md) `6ea6fc1`：`npm run check` 5/5 通过（`unit:backend` 11/11 套件 192/192、`regression` 100/100）。
`npm run check:browser` Chromium 10/10 通过（新增 `sales-reports-admin`、`dual-role-governance`，连同既有 8 套全绿）。
`npm run check:db`（含各模块迁移与 HTTP 套件）已通过类型检查；当前 shell 待重新登录激活本地 Docker socket，本轮未跑容器实库。

2026-12-12 · [会员资料、画像推荐与优惠券 P3](member-marketing-summary.md) `8613f04`：`npm run check` 5/5 通过（`unit:backend` 10/10 套件 187/187、`regression` 94/94）。
`npm run check:browser` Chromium 8/8 通过（新增 `member-experience`、`members-marketing-admin`，连同既有 6 套全绿）。
`npm run check:db`（含 `member-marketing`、`after-sales`、`site-ops` 迁移与 HTTP 套件）已通过类型检查；当前 shell 待重新登录激活本地 Docker socket，本轮未跑容器实库。

2026-12-12 · [商家骨架、履约税费与售后闭环 P2](commerce-loop-summary.md) `4e498ce`：`npm run check` 5/5 通过（`unit:backend` 9/9 套件 184/184、`regression` 90/90）。
`npm run check:browser` Chromium 6/6 通过（`after-sales-admin`、`order-lifecycle`、`product-reviews-qa`、`question-moderation`、`refund-admin`、`site-ops-admin`）。
`npm run check:db`（含 `after-sales`、`site-ops` 迁移与 HTTP 套件）已通过类型检查；当前 shell 待重新登录激活本地 Docker socket，本轮未跑容器实库。

2026-12-12 · [评价问答界面、站内运营位与目录收口 P1](b2-content-summary.md) `e6ecf79`：`npm run check` 5/5 通过（`unit:backend` 8/8 套件 179/179、`regression` 85/85）。
`npm run check:browser` Chromium 4/4 通过（`product-reviews-qa`、`question-moderation`、`refund-admin`、`site-ops-admin`）。
`npm run check:db`（含 `site-ops` 迁移与 `review-delivery.spec.ts`）已通过类型检查；当前 shell 会话待重新登录激活本地 Docker socket，本轮未跑容器实库。

2026-12-12 · [评价私有媒体与浏览器基座 P0](review-media-summary.md) `e3a7dcd`：`npm run check` 5/5 通过（`unit:backend` 173/173、`regression` 77/77）；`check:browser` 通过（`refund-admin` 5/5，`/snap/bin/chromium`）。
`npm run check:db`（含 `integration-tests/http/review-delivery.spec.ts`）已接入并通过类型检查；当前 shell 会话在 `usermod -aG docker` 后待重新登录刷新本地 Docker socket，本轮未跑容器实库。

2026-12-11 · 匿名私有上传 `cc5ca04`：真实本地文件和隔离 PostgreSQL 八项通过，本次目录清理成功；根检查 168 条后端测试、62 条根回归。

2026-12-10 · [退款权限收尾](refund-operator-summary.md)：根五阶段、退款账本 10/10、退款 HTTP 15/15、浏览器五项、评价 HTTP 7/7。远程 CI 未运行。

2026-12-10 · [评价 V1 收尾](review-api-summary.md)：根门禁五阶段、本地隔离 HTTP 7/7，远程 CI 未运行。

历史基线：后端单测 69 条通过；前后端类型检查失败；生产构建、浏览器回归未运行。
这不是当前版本结果。[历史检查记录](../phase-one-delivery-plan.md#1-需求与当前状态)

2026-12-10 · 退款安全收尾 `01e7d18`。验证仅覆盖本地层次，不是商户资金验收。

| 入口 | 结果 | 证据边界 |
| --- | --- | --- |
| `npm run check:build` | `807c575` 七阶段 7/7 通过；后端 192/192、根回归 108/108 | 离线双端生产构建通过（`QUALITY_BASE_REF=6d65574` 0 注释）；非云上放量验收 |
| `npm run check:db -- --suite=module` | 真实隔离 PostgreSQL 10/10 | [账本并发回归](refund-safety-summary.md)；当前 shell 待重登 `docker` 组复跑 |
| `npm run check:db -- --suite=http` | 隔离 Medusa / PostgreSQL 13/13（评价 8/8） | 历史隔离库通过；当前 shell 待重登 `docker` 组复跑最新套件 |
| `npm run check:browser` | `807c575` Chromium 10/10 套件通过 | 覆盖报表、双角色治理、会员前后台、售后、订单、评价问答、退款与运营位 |
| `npm run check:stress` | `807c575` 并发守恒压测 5/5 通过 | 验证资金、库存、优惠券与未付超时 TOCTOU 并发不变量；非云端实网压测 |
| `npm run check:backup-drill` | `807c575` 签名备份与恢复演练 5/5 通过 | SHA-256 常量时间验签、篡改拦截与零分差核对；生产实库仍须按 SOP 执行 |
| `npm run check:readiness` | `807c575` `--mode=pre-handover` 通过 | 校验职责分离、Redis TLS 与 IPv6／元数据地址拦截；`go-live` 待甲方密钥 |
| Medusa 生产构建 | 后端与 Admin 均通过（`807c575`） | 构建期无外部 Redis；生产须开启 `MAIKEDE_ENABLE_REDIS=true` 与 `rediss://` |
| Next 15.3.9 生产构建 | 通过（`807c575`），动态目录离线容错预渲染 | 构建运行类型检查并跳过 lint；生产须注入正式 `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` |
| 后端 lint | 0 错误、30 告警 | 本地检查，不把告警计为已修复 |
| 真实商户资金 E2E、Webhook | 外部跳过（待 `C-1` PayPal 密钥） | PayPal 仅连离线替身；甲方移交密钥后做真实扣款与原路退款对账 |
| 生产云域名、TLS、CDN 与远程 CI | 外部跳过（待 `C-2` 云域名与证书） | 已交付[生产部署与移交手册](../production-deployment-and-handover.md)；上线前须跑 `go-live` 核验 |

## 变更记录

- 2026-12-12：P5 生产准备、灾备压测与移交 `807c575` 交付 `R-19 部署、回归与移交`（分布式 Redis 快速失败配置、离线双端构建 `check:build` 7/7、192/192 单测、108/108 回归、10/10 浏览器、压测 5/5、灾备演练 5/5 与移交手册）；外部凭证与云域名保持外部跳过，本地 Docker 实库待重登复跑。
- 2026-12-12：P4 报表与双角色治理 `6ea6fc1` 交付 `R-10 销售报表`、`R-17 商家后台`与 `R-18 平台管理后台`；`check` 5/5（192/192、100/100）与 `check:browser` 10/10 通过，Docker 实库待重登复跑，外部凭证边界不变。
- 2026-12-12：P3 会员与营销 `8613f04` 交付 `R-11 会员账号与注册资料`、`R-12 用户画像与标签`、`R-13 画像推荐与询价入口`与 `R-15 基础优惠券`；`check` 5/5（187/187、94/94）与 `check:browser` 8/8 通过，实库待重登复跑，外部凭证边界不变。
- 2026-12-12：P2 交易与售后闭环 `4e498ce` 交付 `R-1 多商家数据骨架`、`R-7 订单全流程`超时与物流签收、`R-8 运费与销售税`分层税率表及 `R-9 售后`三态退换货入库闭环；`check` 5/5（184/184、90/90）与 `check:browser` 6/6 通过，Docker 实库待重登复跑，外部支付／税务凭证未验。
- 2026-12-12：P1 内容与目录收口 `e6ecf79` 交付 `R-4 评价与问答`前后台与同源媒体代理、`R-14 站内运营位`排期模块及 `R-2 国际站双语顾客端`／`R-3 商品目录与批量维护`搜索与 XLSX 加固；`check` 5/5（179/179、85/85）与 `check:browser` 4/4 通过，Docker 实库待重登复跑，真实商品表与证书仍待提供。
- 2026-12-12：P0 私有媒体与浏览器基座 `e3a7dcd` 完成受控签名媒体流、有界上传补偿与复用浏览器基座；`check` 5/5（173/173、77/77）与 `check:browser`（5/5）通过，Docker 实库待重登复跑，`R-4 评价与问答`界面留待 P1 前后台界面阶段。
- 2026-12-10：受管退款自托管读写权限默认拒绝；浏览器验证撤权时清空旧记录，真实资金未验。
- 2026-12-10：评价 V1 本地 API 收尾；自托管问答审核、并发及迁移证据更新，图片与页面未验。
- 2026-12-10：退款安全本地交付 5/5；隔离 HTTP 13/13、账本 10/10、浏览器 4 项，真实资金未验收。
- 2026-12-10：退款安全检查点 3/5；持久账本真实 PG 10/10，网关执行和 Admin 尚未交付。
- 2026-12-10：退款安全检查点 2/5；退款授权和隔离 HTTP 门禁通过，资金流程与 UI 未交付。
- 2026-12-10：退款安全检查点 1/5；真实 PG16 基础探针及清理通过，售后与支付状态不提升。
- 2026-12-10：支付契约离线完成；根构建门禁 7/7，后端 125/125、根回归 31/31。真实验收不变。
- 2026-12-10：首轮本地根门禁 5/5、后端 69/69、根回归 23/23。CLI 未知参数退出 2。
- 2026-12-10：建立 19 项状态台账，分开实现、历史验收、当轮证据和外部跳过。
