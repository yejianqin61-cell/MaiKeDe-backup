# 评价私有媒体与浏览器基座：P0 小结

2026-12-12 · 基线 `6d65574` · 收尾 `e3a7dcd`

## 1. 交付

**私有评价图片改为短效签名流读取，上传失败自动补偿，浏览器门禁可在 Ubuntu 自动发现 Chromium。** 商品页评价与 Admin 问答界面留待 P1 前后台界面阶段交付。

| 项目 | 位置 | 变更 | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 受控媒体流 | `src/api/store/.../media/[index]` | 新增 | 完成 | 5 分钟 HMAC 令牌校验魔数与 5 MiB 多分块上限后流式返回图片（`0a097c7`、`e3a7dcd`）。 |
| 旧交换接口 | `src/api/store/.../reviews/images` | 移除 | 完成 | 旧 `/images` 交换端点固定返回 410，不再暴露底层存储键（`0a097c7`）。 |
| 有界上传与补偿 | `src/workflows/review.ts` | 修改 | 完成 | 限 22 MiB 请求体；预占 `(customer_id, product_id)` 唯一位，失败清理文件与预留（`3bdc116`、`e3a7dcd`）。 |
| 浏览器隔离基座 | `tests/browser/harness.mjs` | 新增 | 完成 | 统一隔离 Vite 与临时配置目录，自动发现 Ubuntu `/snap/bin/chromium`（`499a08e`）。 |

`npm run check`：五阶段 5/5 通过，`unit:backend` 173/173，`regression` 77/77。
`npm run check:browser`：隔离浏览器门禁通过，`refund-admin` 5/5。
`npm run check:db`：PostgreSQL 套件（`integration-tests/http/review-delivery.spec.ts`）已完成接入与类型检查。
当前终端会话在 `usermod -aG docker` 后待重新登录刷新本地 Docker socket，本轮未在当前 shell 跑容器实库。

## 2. 影响

公开评价列表不暴露私有存储键，只签发绑定商品、评价、序号的 5 分钟 HMAC-SHA256 地址（`GET /store/products/:id/reviews/:review_id/media/:index?token=`）。
读取端在刷出响应头前完整核对 PNG/JPEG/WebP 魔数与 5 MiB 多分块上限，避免超限流吐出半截 `200` 响应或吞掉缺失文件的 `404`。

评价提交先拦截稀疏 `images` 数组并确认文件服务已注册，再落库 `pending` 唯一预留并顺序写盘。
任一张图片写盘或评价激活失败都会删除已写私有文件并释放预留行，买家无需人工清库即可重试。

浏览器回归统一收归 `npm run check:browser`，消除固定发行版路径假设，后续 P1 前后台界面阶段可直接复用同一基座。

## 3. 仍缺什么

- `R-4 评价与问答`的商品页评价展示、带图提交表单、问答列表与 Admin 审核界面尚未交付，留待 P1 前后台界面阶段实现。
- 当前 shell 会话尚未重新登录激活 `docker` 组权限，`npm run check:db -- --suite=review-http` 尚未在本地 PostgreSQL 容器重跑 `e3a7dcd`。
- 已安装 RBAC 的部署授权模式、远程 CI 与生产历史评价迁移仍未验证；[需求台账](implementation-status.md)不提升 `R-4 评价与问答`的一期验收状态。
