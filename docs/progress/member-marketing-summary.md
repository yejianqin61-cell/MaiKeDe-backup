# 会员资料、画像推荐与优惠券：P3 小结

2026-12-12 · 基线 `ef080f6` · 收尾 `8613f04`

## 1. 交付

**可配置注册资料、用户画像打标与安全导出、普通／企业推荐分流及优惠券并发核销与退款分摊已通过根门禁与八套 Chromium 回归。** 外部登录／支付凭证核对与本地 Docker PostgreSQL 实库复跑仍待外部条件就绪。

| 项目 | 位置 | 变更 | 状态 | 影响 |
| --- | --- | --- | --- | --- |
| 注册资料策略与防注入 | `member-policy`、`middlewares.ts` 及注册流 | 新增 | 完成 | 可配置必填项；`signup` 前置校验并由 `denyStoreCustomerMetadata` 阻断原生接口篡改标签（`5419875`、`8613f04`）。 |
| 用户画像标签与导出 | `lib/customer-tags.ts` 及 `profiles/export` | 新增 | 完成 | 幂等重算系统标签，按读／写／导出名单隔离授权，中和零宽与控制符前缀的 CSV 公式注入（`5419875`、`8613f04`）。 |
| 画像推荐与询价分流 | `recommendations` 及 `MemberPortalCard` | 新增 | 完成 | 按普通与企业账号分流商品推荐和定制询价入口，响应带 `private, no-store` 防缓存串号（`5419875`、`8613f04`）。 |
| 基础优惠券与退款分摊 | `lib/coupon-engine.ts` 及 `coupons/redeem` | 新增 | 完成 | 支持首单／限额／互斥叠加，双锁防同键跨券竞态、失败回退计数，并精确到分按比例核算退款（`5419875`、`8613f04`）。 |

`npm run check`：五阶段 5/5 通过，`unit:backend` 10/10 套件 187/187 用例，`regression` 94/94 用例。
`npm run check:browser`：Chromium 8/8 套件通过（新增 `member-experience` 与 `members-marketing-admin`）。
`npm run check:db`：`member-marketing` 迁移已通过类型检查；当前 shell 待重新登录激活本地 Docker socket。

## 2. 影响

`R-11 会员账号与注册资料`支持运营动态配置必填注册项，并在 Next.js `signup` 创建账号前先行校验。
原生 `POST /store/customers` 与 `/me` 挂载 `denyStoreCustomerMetadata`，阻止客户端自写 `customer_tags` 或绕过资料策略。

`R-12 用户画像与标签`与 `R-13 画像推荐与询价入口`按 `MEMBER_OPERATOR_READ_IDS`、`WRITE_IDS`、`EXPORT_IDS` 三权名单保护后台与 CSV 导出。
前台按普通会员与企业账号分流推荐商品和询价卡片，个性化接口统一输出 `Cache-Control: private, no-store`。

`R-15 基础优惠券`按固定顺序获取 `(coupon, customer)` 双锁，严格校验布尔 `dry_run` 与幂等重放时的购物车归属。
核销落库失败自动补偿回退 `redeemed_count`，部分退款按实付分值比例守恒扣减可退上限。

## 3. 仍缺什么

- 当前终端会话尚未重新登录激活 `docker` 组权限，`member-marketing` 数据库迁移与跨进程实库并发核销尚未在当前 shell 跑真实 PostgreSQL 容器。
- `R-11 会员账号与注册资料`若启用外部第三方登录渠道，仍待外部 OAuth 凭证就绪后复验。
- `R-15 基础优惠券`与真实支付扣款、原路退款网关的对账随 `R-16 支付中心`凭证就绪后复验；[需求台账](implementation-status.md)保留实库与外部凭证边界。
