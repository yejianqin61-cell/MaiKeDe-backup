# MaikeDe 一期生产部署、灾备恢复与甲方凭证移交手册

> **结论先行**：一期 `R-1` 至 `R-19` 代码、双角色权限矩阵、双端生产构建（`medusa build` + `next build`）、240 并发资金/库存守恒压测、逻辑备份防篡改与隔离恢复演练已在仓库内闭环。切换生产前须由甲方补齐 **PayPal Live/Sandbox 密钥、生产域名与 TLS、真实商品合规证书扫描件**，并通过 `npm run check:readiness -- --mode=go-live` 返回 `0` 后方可对外放量。

- **范围**：覆盖国际站（`USD` / `EUR`，中英双语）自营电商一期部署拓扑、环境变量与密钥红线、发布与回滚步骤、每日备份与隔离恢复 SOP、岗位权限账号矩阵（`R-17` vs `R-18`）及甲方凭证移交清单。国内站独立定价、真实多商家自动拆单分账、第三方税率网关直连与 OAuth/短信登录不在一期自营上线范围内。

---

## 1. 上线准入总览

| 检查关口 | 验证命令 | 通过判据 | 当前状态 |
| --- | --- | --- | --- |
| 代码红线、类型、单测与对抗回归 | `npm run check` | 5 阶段全 `0`（0 注释、前后端 `tsc`、Jest 单测、Node 回归） | 已通过 |
| 前后端与 Admin 生产构建 | `npm run check:build` | 7 阶段全 `0`（含 `.medusa/server`、Admin 静态包、`.next`） | 本轮执行核验 |
| 真实 Chromium 交互与吊销回归 | `npm run check:browser` | 10 套隔离浏览器套件全 `0` | 已通过 |
| 高并发资金/库存/TOCTOU 压测 | `npm run check:stress` | `.quality/stress.json` 5 组并发场景 `passed: true` | 本轮执行核验 |
| 备份签名、篡改拦截与隔离恢复演练 | `npm run check:backup-drill` | `.quality/backup-drill.json` 账本零分差、篡改必拒 | 本轮执行核验 |
| 架构就绪核验（不含甲方外部密钥） | `node scripts/verify-production-readiness.mjs --mode=pre-handover ...` | `architecture_ready: true`，阻断项为 `0` | 已就绪 |
| 正式放量核验（含甲方外部密钥） | `node scripts/verify-production-readiness.mjs --mode=go-live ...` | `ready: true`，甲方密钥与生产域名齐备 | **待甲方移交凭证** |

---

## 2. 生产拓扑如何部署

```
[Cloudflare / CDN (HTTPS + WAF)]
   ├── shop.maikede.com  ──► Next.js 15 Storefront (多实例无状态, 端口 8000)
   │                           └─ /api/review-media/* 同源私有图片流代理 (5 MiB + 魔数 + SSRF 守卫)
   └── api.maikede.com / admin.maikede.com ──► Medusa 2.23.1 Backend & Admin (server + worker, 端口 9000)
                                                 ├─ PostgreSQL 16 (sslmode=verify-full, 每日 pg_dump)
                                                 ├─ Redis 7 TLS (rediss://, MAIKEDE_ENABLE_REDIS=true)
                                                 │    └─ cache-redis / event-bus-redis / locking-redis / workflow-engine-redis
                                                 └─ 私有评价媒体存储卷 (.private-files 或私有对象存储, 严禁公开桶)
```

### 为什么生产必须开启 `MAIKEDE_ENABLE_REDIS=true`

Medusa v2 在未配置真实 Redis 时默认退化为单进程内存 `fake redis`。多实例或 `server` + `worker` 分离部署下，内存锁与事件总线无法跨进程同步，会破坏未付超时扫单、库存扣减与工作流调度。生产环境必须同时设置 `MAIKEDE_ENABLE_REDIS=true` 与非回环 `rediss://` 地址，`medusa-config.ts` 将自动挂载分布式缓存、事件总线、分布式锁与工作流引擎。

---

## 3. 甲方需移交哪些外部凭证与资料

以下项目不改变代码结构，甲方交付后填入生产密钥管理系统并执行复验命令即可完成最终签收：

| 编号 | 需甲方提供项 | 注入变量或位置 | 交付后复验动作 |
| --- | --- | --- | --- |
| C-1 | PayPal Sandbox 与 Live 商户应用凭证 | `PAYPAL_CLIENT_ID`、`PAYPAL_CLIENT_SECRET`、`PAYPAL_ENVIRONMENT=live`、`PAYPAL_RETURN_URL`、`PAYPAL_CANCEL_URL` | 在批准窗口做 `$1.00` 真实扣款与受控 `refund-intents` 原路全额/部分退款对账 |
| C-2 | 生产域名解析、TLS 证书与 CDN 规则 | `STORE_CORS`、`ADMIN_CORS`、`AUTH_CORS`、`MEDUSA_BACKEND_URL`、`NEXT_PUBLIC_BASE_URL` | 核验 HTTPS 强制跳转、`/api/review-media/*` `Cache-Control: private` 不被 CDN 缓存 |
| C-3 | 首批上架 SKU 真实双语表与合规证书扫描件 | Admin 商品批量导入与 `certification_type` / `certification_number` / `certification_file_url` | 商家账号提交审核 → 平台账号在 `Operations & Governance` 核验通过并发布 |
| C-4 | 生产 Publishable API Key（绑定国际站 Sales Channel） | `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` | 构建 Storefront 后核验 `/us`（USD）与 `/de`（EUR）目录、运费与州税/VAT 试算 |
| C-5 | （可选）信用卡 / Apple Pay 渠道或第三方实时税率网关 | 后续渠道 Provider 配置 | 当前一期使用 PayPal + 内置 50 州+DC/欧盟 VAT 确定性税表；若启用外部网关需另行补验 |

---

## 4. 岗位角色与后台权限如何隔离（R-17 vs R-18）

自托管 Medusa 2.23.1 默认不安装企业版 RBAC 模块，**严禁用隐藏菜单替代后端接口鉴权**。所有 `/admin/*` 路由均由 `operatorPolicy` 默认拒绝（未列入白名单一律 `403`），且生产环境禁止同一账号同时持有 `MERCHANT_OPERATOR_WRITE_IDS` 与 `PLATFORM_ADMIN_WRITE_IDS`（职责分离原则）：

| 岗位角色 | 环境变量白名单 | 允许的操作面 | 被拒绝的操作面（UI 隐藏 + API `403`） |
| --- | --- | --- | --- |
| 自营商品与履约运营（`R-17`） | `MERCHANT_OPERATOR_READ_IDS`、`MERCHANT_OPERATOR_WRITE_IDS`、`INQUIRY_OPERATOR_*`、`QUESTION_MODERATOR_*` | 自营工作台、低库存预警、商品提交平台审核、定制询价报价、问答审核、自营维度销售报表 | 平台商品审核审批、站内运营位、会员注册策略、画像 CSV 导出、跨商家报表、直改 `metadata:null` 或未审直接上架 |
| 财务与售后专员（`R-9` / `R-16`） | `REFUND_OPERATOR_READ_IDS`、`REFUND_OPERATOR_WRITE_IDS`、`SALES_REPORT_READ_IDS` | 退换货审批与入库回补、受控退款意图（`prepare/execute/reconcile`）、销售与退款对账报表 | 原生无保护 `/admin/payments/:id/refund`（全局 `403` 封死）、平台治理写操作 |
| 平台合规与运营管理员（`R-18`） | `PLATFORM_ADMIN_READ_IDS`、`PLATFORM_ADMIN_WRITE_IDS`、`SITE_OPS_OPERATOR_*`、`MEMBER_OPERATOR_READ/WRITE_IDS` | 平台商品认证合规审批上下架、首页/分类/专题排期运营位、注册字段策略、画像推荐与优惠券配置、全局销售报表 | 建议与会员明文导出分离授权 |
| 数据合规导出专员（`R-12`） | `MEMBER_OPERATOR_EXPORT_IDS` | `/admin/customers/profiles/export` 防公式注入画像 CSV 导出 | 无其他写权限 |

---

## 5. 发布、迁移与回滚怎么执行

### 标准发布步骤

1. **配置与密钥门禁预检**（未过严禁继续）：
   ```bash
   node scripts/verify-production-readiness.mjs \
     --mode=go-live \
     --backend-env=/etc/maikede/backend.env \
     --storefront-env=/etc/maikede/storefront.env
   ```
2. **变更前强制备份**（见第 6 节备份命令，确认生成 `.dump` 与 `manifest.json` 校验通过）。
3. **执行质量、压测与生产构建**：
   ```bash
   npm run check:build
   npm run check:browser
   npm run check:stress
   npm run check:backup-drill
   ```
4. **执行数据库迁移与自营归属回填**：
   ```bash
   cd maikede-backend/apps/backend
   npx medusa db:migrate
   ```
5. **滚动重启 Backend（`server` + `worker`）与 Storefront**：
   - Backend：`cd maikede-backend/apps/backend/.medusa/server && NODE_ENV=production npm run start`
   - Storefront：`cd maikede-storefront && NODE_ENV=production ./node_modules/.bin/next start -p 8000`
6. **冒烟巡检**：核验首页首屏响应、商品详情评价图片同源流、购物车运费税费试算、后台 `Sales Reports` 与 `Operations & Governance` 权限边界。

### 紧急回滚步骤

1. 将流量切回上一版镜像或发布目录（`.medusa/server` 与 `.next` 构建产物按 Git Commit SHA 归档保留最近 3 版）。
2. 若本轮包含破坏性数据变更（一期迁移均为新增表/索引，向前兼容），严禁在生产库直接覆盖回滚：先用隔离库按第 6 节恢复并核对 `Sales Reports` 账本一致后，再在维护窗口切换连接串。

---

## 6. 每日备份与隔离恢复演练怎么做

### 每日定时备份（RPO ≤ 24h，建议生产开启 PG WAL 归档将 RPO 压至 ≤ 15min）

1. **PostgreSQL 自定义压缩转储**（参数由 `buildPgDumpArgs` 统一约束）：
   ```bash
   pg_dump --format=custom --no-owner --no-acl --compress=6 \
     --file=/var/backups/maikede/pg-$(date -u +%Y%m%dT%H%M%SZ).dump \
     "$DATABASE_URL"
   ```
2. **私有评价媒体目录同步归档**：对 `.private-files`（或私有对象存储桶）打包并记录 SHA-256 清单，异地加密留存至少 30 天。

### 隔离恢复演练（严禁直连生产库名）

`scripts/backup-restore-drill.mjs` 在代码层强制校验两条防误操作红线：
1. 未显式传入 `MAIKEDE_RESTORE_DRILL_CONFIRMED=1` 一律拒绝执行。
2. 目标数据库名必须包含 `_restore_` 或 `_drill_` 隔离后缀，且不得与 `PRODUCTION_DATABASE_URL` 相同。

标准演练步骤：
```bash
# 1. 运行内置逻辑备份、1字节篡改拦截与账本零分差演练门禁
npm run check:backup-drill

# 2. 在隔离演练库演练真实 pg_restore
createdb maikede_drill_$(date -u +%Y%m%d)
MAIKEDE_RESTORE_DRILL_CONFIRMED=1 pg_restore \
  --clean --if-exists --no-owner --no-acl --exit-on-error --single-transaction \
  --dbname="postgresql://drill_user:drill_pass@pg-drill.internal:5432/maikede_drill_$(date -u +%Y%m%d)" \
  /var/backups/maikede/pg-latest.dump
```
恢复后启动只读验证实例，核对 `/admin/reports/sales` 中 `USD` 与 `EUR` 的 `Gross Captured`、`Settled Refunds`、`Net Sales` 与备份前快照完全一致，并抽检 1 条带图评价私有媒体流可正常加载，即为演练合格。
