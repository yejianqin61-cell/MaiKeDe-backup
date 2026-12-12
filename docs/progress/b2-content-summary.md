# 评价问答界面、站内运营位与目录收口：P1 小结

2026-12-12 · 基线 `1593407` · 收尾 `e6ecf79`

## 1. 交付

**双语评价问答前后台、同源私有媒体代理、站内运营位与目录加固已通过根门禁及四套 Chromium 浏览器回归。** Docker PostgreSQL 实库复跑与真实客户商品表仍待外部条件就绪。

| 项目 | 位置 | 变更 | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 双语评价与问答页 | `ProductReviewsQa` | 新增 | 完成 | 支持 0-3 张图片上传、低分标记徽章与待审提问回执（`8fadd0e`、`e6ecf79`）。 |
| 同源私有媒体代理 | `app/api/review-media/...` | 新增 | 完成 | 10 秒限时、5 MiB 分块截断与魔数校验后同源透传图片（`8fadd0e`、`e6ecf79`）。 |
| 后台问答审核页 | `admin/routes/product-questions` | 新增 | 完成 | 审核与答复队列；遇 401/403 用 `listEpoch` 与 `denyRead` 清空旧列表（`8fadd0e`）。 |
| 站内运营位模块 | `modules/site-ops` 及前后台 | 新增 | 完成 | UTC 半开区间排期、手动下线、读写名单守卫及首页分类页展示（`8fadd0e`、`e6ecf79`）。 |
| 双语搜索与目录修复 | `store` 及 `us-region-store-api` | 修改 | 完成 | `/store?q=` 匹配中英标题与 metadata，钳制越界页码，补齐美区库存渠道关联（`8fadd0e`、`e6ecf79`）。 |
| XLSX 解码边界加固 | `scripts/lib/xlsx-to-csv.ts` | 修复 | 完成 | 拦截解压炸弹、超宽稀疏列跨度、越界实体码点与空共享字符串单元格（`e6ecf79`）。 |

`npm run check`：五阶段 5/5 通过，`unit:backend` 8/8 套件 179/179 用例，`regression` 85/85 用例。
`npm run check:browser`：Chromium 4/4 套件通过（`product-reviews-qa`、`question-moderation`、`refund-admin`、`site-ops-admin`）。
`npm run check:db`：PostgreSQL 迁移与 HTTP 套件已接入并通过类型检查；当前 shell 待重新登录刷新 `docker` 组权限。

## 2. 影响

`R-4 评价与问答`现已贯通商品详情页与 Admin 审核页。
前台图片改走 Next.js 同源代理（`GET /api/review-media/:productId/:reviewId/:index?token=`）。
代理以 10 秒限时按分块校验 5 MiB 上限与文件魔数，不整包驻留内存，也不信任上游 `Content-Type`。

`R-14 站内运营位`新增横幅、分类推荐与专题三类排期，统一按 UTC `start_at <= now < end_at` 与手动下线开关生效。
后台由 `SITE_OPS_OPERATOR_READ_IDS` 与 `SITE_OPS_OPERATOR_WRITE_IDS` 独立守卫，并用安全 URL 契约阻断脚本协议与路径穿越。

`R-2 国际站双语顾客端`与 `R-3 商品目录与批量维护`补齐中英关键词搜索、分页边界钳制、美区库存位置与销售渠道绑定及 `.xlsx` 解码容量上限，防止畸形表格耗尽进程内存。

## 3. 仍缺什么

- 当前终端会话尚未重新登录激活本地 Docker socket，`site-ops` 数据库迁移与评价问答 HTTP 套件尚未在当前 shell 跑真实 PostgreSQL 容器。
- `R-3 商品目录与批量维护`与 `R-6 认证字段与上架校验`仍待客户提供真实商品表格和真实认证证书，尚未用生产主数据复验。
- 已安装 RBAC 的部署授权模式、远程 CI 与真实顾客登录态整站联调尚未验证；[需求台账](implementation-status.md)保留实库与外部主数据边界。
