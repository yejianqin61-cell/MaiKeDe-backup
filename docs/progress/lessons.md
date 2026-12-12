# 工程经验与回归入口

2026-12-12 · V8 · 历史窗口：2026-11-30 至 2026-12-06；追加当前离线验证经验

**历史记录最值得保留的结论：**命令退出成功不保证落库正确；服务可达也不保证业务通过。下面的入口来自历史资料，尚未在当前版本重跑。当前交付状态以[需求台账](implementation-status.md)为准。

## 哪些历史案例值得保留？

| ID | 案例 | 已发生的现象 | 回归入口与断言 |
| --- | --- | --- | --- |
| L-01 | CSV 行尾污染 | CRLF 导入退出 0，但库内币种为 `usd\r`。 | [CSV 回归记录](../tasks/phase-b2/crlf-import-fix.md#开发库复验20002004新加坡时间)：覆盖 LF、CRLF、CR；核对库内币种与回导。 |
| L-02 | 认证复验夹具误报 | 重复 handle 和非法 metadata 使多条判据连锁失败。 | [认证复验](../tasks/phase-b2/r6-recheck-2026-12-01.md#3-本轮-28-条判据)：先断言夹具为空；再核对拒绝、回滚、落库。 |
| L-03 | 多标签页状态丢失 | 会话重置后，分开截图不能证明同一笔询价完整闭环。 | [询价连续补验](../tasks/phase-b2/r5-inquiry-continuous-pass-2026-12-01.md)：同会话比对 ID、金额与库记录。 |
| L-04 | 下单不等于实付 | Manual Payment 创建了订单，但只授权未扣款。 | [交易历史证据](../tasks/phase-a/acceptance.md#6-遗留项)：分开断言订单状态、扣款、退款及账单；缺凭证不标通过。 |
| L-05 | 构建不等于类型检查 | B1 历史生产构建通过，但构建跳过了类型检查。 | [B1 已知边界](../tasks/phase-b1/acceptance.md#未覆盖)：在根门禁分别记录类型检查和构建结果。 |
| L-06 | 旧验收契约不等于新接口 | 旧图片判据是 multipart，后端候选合同改为 base64 data URL。 | [旧判据](../tasks/phase-b2/r4-reviews-acceptance-plan.md#4-验收项--脚本断言对照) · [后端合同](../tasks/phase-b2/r4-backend-contract.md)：按实装更新夹具再复验。 |

## 怎么追加一条经验？

记录观察日期和版本、触发条件、断言、已接入的 CLI/CI 入口、最后一次结果。入口尚未接入就明确写“未接入”。同一种缺陷更新原条目，不复制一行。

可复现问题优先复用现有测试与隔离数据。保留最小输入、预期与实值、退出码；对数据不变量用库或 API 回读。涉及权限、并发、回调，增加相应负例和重复执行。

自动化遇到不可用的外部凭证或证书，记录跳过范围及复验条件。不得用伪造的成功响应代替真实服务证据。

## 当前执行窗口有什么新证据？

类型检查和构建使用同一个根入口记录，策略与回归可单独重跑。本地结果见[门禁证据](implementation-status.md#门禁证据)。Next 构建通过但跳过 lint；Medusa 构建使用 fake Redis，不能证明多实例抗压或高可用。

**L-07 · 用数据流证明支付金额单位。** 2026-12-10，离线红测证实固定除以 100 会把 19.99、5 和 12.34 变成 0.20、0.05 和 0.12。DTO 类型正确没有发现这个错误。

回归已接入 `npm run check` 的后端单测。移除除法并给新会话标记金额契约版本后，PayPal 金额及无效金额检查通过。红测／修复提交为 `355c675`／`8a77d54` 和 `a412687`／`ab822ee`。这不证明真实支付或捕获通过。

**L-08 · 未报价不是零价。** 2026-12-10，前端回归覆盖数量异常、金额缺失、真实零元与报价失败。仅隔离当前方法的失败，不改写其他方法的有效报价。

回归已接入 `npm run test:quality`。[前台数据测试](../../tests/quality/storefront-data.test.mjs#L141-L245)用替身断言缺价不伪造免费、不缓存报价、并发调用不超过 4。没有真实物流或浏览器结算证据。

**L-09 · 服务商重试与运营重按不是同一件事。** 原生 Admin 退款按钮不传业务幂等键，再点可能生成新的退款 ID。为同一次传输重试复用请求 ID，不能防止这种重复业务操作。

受管后台入口现已在隔离环境验证：同一意图只发起一次退款；未知结果保留占额，仅做可信查询，不据超时推断失败。真正资金仍须对账，不能用服务商请求 ID 替代持久业务意图。[阶段证据](refund-safety-summary.md)

**L-10 · 单 HTTP 截止时间不是业务总时限。** `768fa6a` 的离线测试覆盖 OAuth、写请求和响应体悬挂，验证短效令牌不当长期缓存、并发共用一次 OAuth 请求，以及错误不透传原始响应体。

回归已接入 `npm run check`。默认 10 秒按单个 HTTP 请求计；同进程共享请求未验证跨进程或生产负载。完整证据见[支付阶段小结](payment-contract-summary.md)。

**L-11 · 成功创建才获得清理权。** 隔离启动器初版存在两处误删风险：数据库未创建成功就准备清理；按容器名称删除可能误中同名资源。先确认自建成功，清理时再核对不可变 ID 和两项归属标签。

用根命令 `npm run check:db` 复跑真实基础探针，并加 `-- --suite=failure-probe` 验证失败清理。外置数据库归属是操作前提，不是沙盒；退款业务、并发与对账没有被基础探针覆盖。[检查点证据](refund-safety-summary.md)

**L-12 · 探针等于 PG 可达，不等于框架可启动。** 安装版 Medusa test-utils 遇到数字 IPv4 的 `DB_HOST` 会启用 TLS，本地 PostgreSQL 因此反复连接直到超时。首次 HTTP 失败仍清理成功。红测 `e7aed4d`、修复 `936f910`：只在模块和 HTTP 模式校验 localhost 解析并传给子进程，保留数字 `DATABASE_URL` 和独占容器。

**L-13 · 路由正例用真实生成的标识符。** 假订单 ID 掩盖了前缀误判。红测 `5d524f9`、修复 `a816dae`，随后在 `48fb180` 隔离 HTTP 中用 Medusa 生成的订单验证无支付取消返回 200。退款关联的取消仍只有替身覆盖。

复跑入口为 `npm run check:db -- --suite=http`。运行时只使用隔离 PostgreSQL；该入口不证明真实付款、账本占额或跨进程防重放。

**L-14 · 持久占额不能只用同一模块验证。** 2026-12-10，真实隔离 PostgreSQL 回归从新模块实例和独立连接池重新读取未知意图，确认它继续占额。并发准备、领取与完成核对唯一结果、外部退款 ID 唯一，及金额精确到分。

用 `npm run check:db -- --suite=module` 复跑。该组测试证明事务内的退款账本行为，不接支付网关，也不算生产压测。[检查点证据](refund-safety-summary.md)

**L-15 · 新入口不应让旧读取路径暴露授权。** 新的签名授权曾由原生支付读取响应带出。`0faa8dc` 红测复现，`5a1b2ca` 在原生响应脱敏；用 `npm run check:db -- --suite=http` 验证原生路径及丢失响应后的只读恢复。

**L-16 · 分层验证不能合并成真实 E2E。** 真实 PostgreSQL 能证明事务；真实 Medusa HTTP 配网关替身能证明资金流程控制；`npm run check:refund-browser` 用真实组件和 Mock API 验证重复操作。三者都不证明真实商户发生了扣款或退款。

**L-17 · 写前查询不能替代数据库唯一约束。** 评价红测 `1880b7a` 八并发全部返回 201；`0359b84` 得到一条 201、七条 409。不同买家和不同商品都能正常评价。`npm run check:db -- --suite=review-http` 复用真实隔离库，六项通过。

**L-18 · 中间件名称不能证明策略生效。** Medusa 2.23.1 的 `authorize` 在未安装 RBAC 时直接放行。问答用显式名单在隔离 HTTP 验证缺配置、只读和越权；[问答证据](review-api-summary.md)。退款用同一封装证明缺配置与只读身份无写入，旧的认证证据不能替代角色隔离。[退款权限证据](refund-operator-summary.md)

**L-19 · 撤权处理也要让旧响应失效。** 列表若只显示错误却保留旧状态，仍会呈现退款数据。`6b28434`／`6032876` 用并行请求证明列表和详情不在撤权后复现；`npm run check:refund-browser` 可复跑。

**L-20 · 文件名可以泄露身份。** `e81640f` 使用真实 File Local 和合成 PNG 复现顾客 ID 出现在公开列表；`cc5ca04` 把新名匿名化并写到静态目录之外。

`npm run check:db -- --suite=review-http` 的八项通过，核对字节、公开目录为空及新目录清理。
旧文件未改；旧 `/images` 交换接口已在 P0 私有媒体阶段（`0a097c7`）退役返回 410，商品页已在 P1 内容交付阶段（`8fadd0e`）经同源代理接入。[P0 媒体流小结](review-media-summary.md) · [P1 内容收口小结](b2-content-summary.md)

**L-21 · 浏览器门禁不能假设固定 Chrome 发行版路径。** 2026-12-12（`499a08e`／`e3a7dcd`），迁移至 Ubuntu 后本机无 Playwright 浏览器缓存且不存在 `/opt/google/chrome/chrome`，但存在 `/snap/bin/chromium`，固定路径假设导致浏览器回归直接启动失败。

抽离 `tests/browser/harness.mjs` 按环境变量与候选路径自动发现可用 Chromium，并为每次运行分配独立 Vite 端口与临时配置目录。
断言沉淀在 `tests/quality/browser-harness.test.mjs`，已接入 `npm run check`（`regression` 77/77 通过）与 `npm run check:browser`（`refund-admin` 5/5 通过）。

**L-22 · 分块流只校验首块会泄漏超限半截响应并吞掉 404。** 2026-12-12（`e3a7dcd`），64 KiB 分块文件流若在刷出 `Content-Type` 后才在后续分块累计超过 5 MiB，或首块之后才暴露魔数不符与底层文件缺失，就会泄漏半截 `200` 响应体或把缺失吞成流异常而非 `404`。

`src/api/store/products/[id]/reviews/[review_id]/media/[index]/route.ts` 改为在写出响应头前完整读入并核对 5 MiB 上限与魔数，缺文件统一返回 `404`。
多块对抗断言沉淀在 `tests/quality/review-media-adversarial.test.mjs`，已接入 `npm run check`，最近一次 `regression` 77/77 通过。

**L-23 · 稀疏数组与前置依赖解析必须在唯一预留前拦截。** 2026-12-12（`3bdc116`／`e3a7dcd`），JavaScript 稀疏 `images` 数组会跳过 `.map`／`.forEach` 逐项校验，而未注册的文件模块容器令牌若在写入 `pending` 唯一预留行之后才报错，会把 `(customer_id, product_id)` 预留遗留在挂起状态。

`src/lib/review-input.ts` 改为按索引逐位拒绝空洞元素，`src/workflows/review.ts` 在落库 `pending` 预留前先解析文件服务并在部分上传失败时补偿删除私有文件与预留行。
对抗断言沉淀在 `tests/quality/review-media-adversarial.test.mjs`，已接入 `npm run check`，最近一次 `unit:backend` 173/173、`regression` 77/77 通过。

**L-24 · 跨子项目挂载浏览器组件须对齐 React 实例与运行时环境变量。** 2026-12-12（`8fadd0e`），从 React 18 后端根目录启动 Vite 挂载 React 19 前台组件时加载了双份 React 实例，且未保护的 `process.env` 读取脱离 Next 编译期替换后直接在浏览器抛错。

`tests/browser/harness.mjs` 新增 `appSubdir: "maikede-storefront"` 使 Vite 从目标子项目解析单一 React 实例，前台代码改用 `typeof process !== "undefined"` 安全读取运行时变量。
该约束已接入 `npm run check:browser`，最近一次四套 Chromium 套件（`product-reviews-qa`、`question-moderation`、`refund-admin`、`site-ops-admin`）4/4 通过。

**L-25 · 同源媒体代理不能整包读入内存或信任上游 Content-Type。** 2026-12-12（`e6ecf79`），Next.js 媒体代理若用 `arrayBuffer()` 整包缓冲并透传上游响应头，遇到超大流会有内存耗尽风险，也会放行伪造的 `Content-Type` 或非法后端地址配置。

`maikede-storefront/src/app/api/review-media/[productId]/[reviewId]/[index]/route.ts` 改为校验 `MEDUSA_BACKEND_URL` URL 合法性，使用 10 秒截止时间的分块读取器在超过 5 MiB 时提前中止，并按魔数输出类型。
对抗断言沉淀在 `tests/quality/p1-adversarial.test.mjs`，已接入 `npm run check`，最近一次 `regression` 85/85 通过。

**L-26 · 自研 XLSX 解码须限制解压体积、稀疏列跨度与非法实体码点。** 2026-12-12（`e6ecf79`），不可信 `.xlsx` 可通过越界 ZIP 偏移、deflate 解压炸弹、`<c r="ZZZZZZ1">` 触发的约 3.21 亿槽位稀疏数组、`&#x110000;` 越界码点及空 `<c t="s"/>` 单元格引发内存膨胀或解码异常。

`maikede-backend/apps/backend/src/scripts/lib/xlsx-to-csv.ts` 对 ZIP 偏移、解压字节上限、列跨度、XML 实体码点与空共享字符串单元格施加硬边界。
对抗断言沉淀在 `tests/quality/p1-adversarial.test.mjs` 与 `xlsx-to-csv.unit.spec.ts`，已接入 `npm run check`，最近一次 `unit:backend` 179/179、`regression` 85/85 通过。

**L-27 · 超时取消不能缺省信任订单聚合支付状态或跳过二次重查。** 2026-12-12（`6eb5f68`／`4e498ce`），原始 `query.graph` 订单若未加载 `payment_collections` 会把已付款订单误判为未付，且扫描至取消间隙到达的并发支付回调（TOCTOU）会导致误取消已付订单。

`maikede-backend/apps/backend/src/lib/unpaid-order-timeout.ts` 强制校验 `payment_collections` 字段存在，并在执行取消前按单笔订单加锁二次重查最新支付集合状态。
断言沉淀在 `p2-commerce-loop.unit.spec.ts` 与 `tests/quality/p2-adversarial.test.mjs`，已接入 `npm run check`，最近一次 `unit:backend` 184/184、`regression` 90/90 通过。

**L-28 · 退换货与退款必须共享同一实收净额与数量天花板。** 2026-12-12（`4e498ce`），`exchange_rebook` 若与 100% `refund_only` 或独立 `payment.refunds` 分开核算会超出实收净额，且二进制浮点 `* 100` 在半分位会产生舍入漂移。

`after-sales-contract.ts` 与售后接口改用定点十进制解析分值，扣减独立退款后统一核算退款加换货占用的行件数与实收净额上限，阻断全额退款叠加免费换货。
对抗断言沉淀在 `tests/quality/p2-adversarial.test.mjs`，已接入 `npm run check`，最近一次 `regression` 90/90 通过。

**L-29 · 实物退货入库不能在仓位缺失时静默跳过回补。** 2026-12-12（`4e498ce`），缺少 `inventory_item_id` 或 `location_id` 时若直接标记 `received_restocked` 会造成账面入库但库存未增，多行回补中途失败也会留下半截库存变更。

售后流转接口改为先核实有效履约仓库位置再单次执行库存调增，任一行回补失败即对已调增行执行补偿回滚并拒绝状态流转。
对抗断言沉淀在 `tests/quality/p2-adversarial.test.mjs`，已接入 `npm run check`，最近一次 `regression` 90/90 通过。

**L-30 · 自建资料路由不能放任框架原生顾客接口直写 metadata。** 2026-12-12（`5419875`／`8613f04`），即便 `/store/customers/me/profile` 校验了资料并保护标签，客户端仍可直连原生 `POST /store/customers` 或 `/me` 自注入 `customer_tags` 或绕过 `member-policy`。

`src/api/middlewares.ts` 挂载 `denyStoreCustomerMetadata` 拒绝顾客侧原生接口携带 `metadata`，同时 Next.js `signup` 在创建顾客前先行校验 `member-policy`。
对抗断言沉淀在 `tests/quality/p3-adversarial.test.mjs`，已接入 `npm run check`，最近一次 `regression` 94/94 通过。

**L-31 · 优惠券核销须双锁排序、校验幂等购物车归属并在写库失败时回退计数。** 2026-12-12（`8613f04`），同一 `business_key` 并发请求不同优惠券若只锁单券会发生跨券竞态，写核销记录失败不回退会虚占 `redeemed_count`，非严格布尔 `dry_run` 或跨购物车重放幂等键也会污染核销状态。

`src/api/store/coupons/redeem/route.ts` 改为按固定顺序加 `(coupon, customer)` 双锁、严格校验布尔 `dry_run`、在幂等重放时核对购物车一致性，并在落库失败时补偿扣回 `redeemed_count`。
断言沉淀在 `p3-member-marketing.unit.spec.ts` 与 `tests/quality/p3-adversarial.test.mjs`，已接入 `npm run check`，最近一次 `unit:backend` 187/187、`regression` 94/94 通过。

**L-32 · CSV 公式注入防御须剥离零宽字符、C1 控制符与双向排版符前缀。** 2026-12-12（`8613f04`），仅跳过常规 `\s` 检测首字符时，前置零宽字符（`\u200b`..`\u200f`、`\ufeff`）、C1 控制符（`\u0085`）或双向控制符（`\u202e`）的 `=+-@|\t` 单元格仍可能被表格软件当作公式执行。

`src/lib/customer-tags.ts` 在 CSV 清洗时剥离控制字符并穿透零宽与格式字符前缀识别公式起首，统一转义单引号并清理换行。
对抗断言沉淀在 `tests/quality/p3-adversarial.test.mjs`，已接入 `npm run check`，最近一次 `regression` 94/94 通过。

**L-33 · 原生商品更新的 metadata:null 深合并抹除与批量／导入发布绕过须在中间件层拦截。** 2026-12-12（`ef862d1`／`6ea6fc1`），MikroORM／`@medusajs/product` 对 `metadata: null` 的 `deepUpdate` 会整块清空商品审计元数据。
同时，商家若经原生单品、批量编辑或 CSV 导入直传 `status: "published"`，即可绕过平台提审或越权篡改他商商品。

`guardPlatformProductAuditMetadata` 与 `middlewares.ts` 现显式拒绝 `metadata: null`、未获平台批准的直发与批量发布、跨商家改删，以及非平台写权限调用原生 CSV 商品导入路由。
对抗断言沉淀在 `tests/quality/p4-adversarial.test.mjs`，已接入 `npm run check`（`unit:backend` 192/192、`regression` 100/100 通过）与 `npm run check:browser`（`dual-role-governance` 通过）。

**L-34 · 后台权限守卫须用文件系统级路由扫描防止新增端点或原生导入漏挂中间件。** 2026-12-12（`6ea6fc1`），单路由手工单测容易漏掉新增的自定义 `/admin/**` 方法或框架原生 `/admin/products*` 批处理／导入子路径，一旦漏挂中间件就会在无 RBAC 的自托管环境退化为默认放行。

`tests/quality/p4-adversarial.test.mjs` 新增文件系统级路由与 HTTP 方法扫描，断言每一个自定义 `/admin/**` 导出方法及原生商品写／导入路径均在 `src/api/middlewares.ts` 显式受控。
该扫描随 `npm run check` 自动运行，最近一次 `regression` 100/100 通过。

**L-35 · 多币种拆单销售报表须以行项目真实归属覆盖伪造元数据并去重合并多源退款。** 2026-12-12（`ef862d1`／`6ea6fc1`），信任顶层 `order.metadata.merchant_id` 会被伪造归属污染，多商家拆单不按行隔离也会泄漏整单营收。
此外，`BigNumber` `{ value }` 对象、超千条未分页查询及关联／未关联 `after_sales` 与支付退款并存会导致漏算或双重扣减。

`src/lib/sales-report.ts` 与报表路由改以商品行真实商家归属核算拆单份额，解包 `BigNumber` `{ value }`，并分页拉取全量 `listRefundIntents` 与 `listAfterSalesRequests`。
多源退款统一按 `unbackedAfterSalesMinor = max(0n, unlinkedAfterSales - unlinkedPaymentRefund)` 去重守恒。
断言沉淀在 `p4-admin-reports-roles.unit.spec.ts` 与 `tests/quality/p4-adversarial.test.mjs`，已接入 `npm run check`（`unit:backend` 192/192、`regression` 100/100 通过）。

**L-36 · 报表时区日历窗口须同 UTC 瞬时窗口解耦并严控跨世纪周桶与最大偏移边界。** 2026-12-12（`6ea6fc1`），把本地日历日直接按 UTC 截断会使 `America/New_York` 与 `Asia/Shanghai` 在 `1969-12-31`、`2101-01-01` 等边界落入错误 ISO 周桶。
放任超过 `+14:00` 的非法时区偏移或混用自营商家常量名，同样会破坏跨模块统计口径一致。

`src/lib/sales-report.ts` 严格分离本地时区日历窗口与 UTC 瞬时窗口，校验合法 IANA 时区及最大 `+14:00` 偏移下的 ISO 周桶归属，同时 `merchant-ownership.ts` 统一导出 `SELF_MERCHANT_ID = "merch_maikede_self"`。
断言沉淀在 `tests/quality/p4-adversarial.test.mjs`，已接入 `npm run check`（`regression` 100/100 通过）与 `npm run check:browser`（10/10 套件通过）。

**L-37 · Medusa 构建期容器初始化不跳过 Redis，而生产启用 Redis 必须对畸形地址快速失败。** 2026-12-12（`26932e2`／`807c575`），`medusa build` 生成类型时调用 `initializeContainer(..., { skipDbConnection: true })` 却不跳过急切连接的 Redis 模块。
反之在生产开启 `MAIKEDE_ENABLE_REDIS=true` 时，若对畸形或含 NUL 字节的 `REDIS_URL` 静默回退到内存 fake Redis，多实例分布式锁与事件总线会静默失效。

`medusa-config.ts` 默认在离线构建与本地单测不挂载外部 Redis，而在 `MAIKEDE_ENABLE_REDIS=true` 时严格校验 `redis://`／`rediss://` URL 并拒绝 NUL 字节，违例立即报错退出。
断言沉淀在 `tests/quality/p5-production-and-recovery.test.mjs`，已接入 `npm run check:build`（7/7 阶段、`regression` 108/108 通过）。

**L-38 · 动态目录页的静态参数生成须容忍构建期无后端并过滤空句柄。** 2026-12-12（`26932e2`／`807c575`），Next.js 在 `next build` 阶段执行 `categories`、`collections`、`products` 页面的 `generateStaticParams`。
离线构建直连后端会因 `ECONNREFUSED` 中断，上游返回空 `handle` 或空 `countryCode` 也会拼出非法静态路由参数。

前台动态目录页统一捕获构建期离线连接错误并降级为空预渲染列表，同时过滤空句柄与空白国家码，保证 CI 与本地离线构建可复现。
断言沉淀在 `tests/quality/p5-production-and-recovery.test.mjs`，已接入 `npm run check:build`（7/7 阶段通过）。

**L-39 · 生产准入与灾备恢复脚本须阻断 IPv6 映射回环／云元数据地址、参数注入及软链逃逸。** 2026-12-12（`807c575`），只拦截字面量 `localhost`／`127.0.0.1` 会放行 `[::ffff:127.0.0.1]` 与链路本地元数据地址 `169.254.169.254`。
同时，灾备脚本若缺少 `pg_dump`／`pg_restore` `--` 选项隔离、生产库端点别名比对、`lstatSync` 符号链接检查或常量时间验签，会带来参数注入、误写生产库与路径逃逸风险。

`scripts/verify-production-readiness.mjs` 与 `scripts/backup-restore-drill.mjs` 现统一拦截 IPv4／IPv6 回环、私网与链路本地地址，隔离 CLI 参数并拒绝恢复到同端点生产库，使用 `lstatSync` 阻断软链且以 `timingSafeEqual` 校验 SHA-256 签名。
对抗断言沉淀在 `tests/quality/p5-production-and-recovery.test.mjs`，已接入 `npm run check`（`regression` 108/108 通过）与 `npm run check:backup-drill`（5/5 通过）。

## 变更记录

- 2026-12-12：新增 `L-37 Medusa 构建期容器初始化不跳过 Redis，而生产启用 Redis 必须对畸形地址快速失败`、`L-38 动态目录页的静态参数生成须容忍构建期无后端并过滤空句柄`、`L-39 生产准入与灾备恢复脚本须阻断 IPv6 映射回环／云元数据地址、参数注入及软链逃逸`。
- 2026-12-12：新增 `L-33 原生商品更新的 metadata:null 深合并抹除与批量／导入发布绕过须在中间件层拦截`、`L-34 后台权限守卫须用文件系统级路由扫描防止新增端点或原生导入漏挂中间件`、`L-35 多币种拆单销售报表须以行项目真实归属覆盖伪造元数据并去重合并多源退款`、`L-36 报表时区日历窗口须同 UTC 瞬时窗口解耦并严控跨世纪周桶与最大偏移边界`。
- 2026-12-12：新增 `L-30 自建资料路由不能放任框架原生顾客接口直写 metadata`、`L-31 优惠券核销须双锁排序、校验幂等购物车归属并在写库失败时回退计数`、`L-32 CSV 公式注入防御须剥离零宽字符、C1 控制符与双向排版符前缀`。
- 2026-12-12：新增 `L-27 超时取消不能缺省信任订单聚合支付状态或跳过二次重查`、`L-28 退换货与退款必须共享同一实收净额与数量天花板`、`L-29 实物退货入库不能在仓位缺失时静默跳过回补`。
- 2026-12-12：新增 `L-24 跨子项目挂载浏览器组件须对齐 React 实例与运行时环境变量`、`L-25 同源媒体代理不能整包读入内存或信任上游 Content-Type`、`L-26 自研 XLSX 解码须限制解压体积、稀疏列跨度与非法实体码点`。
- 2026-12-12：新增 `L-21 浏览器门禁不能假设固定 Chrome 发行版路径`、`L-22 分块流只校验首块会泄漏超限半截响应并吞掉 404`、`L-23 稀疏数组与前置依赖解析必须在唯一预留前拦截`，同步 `L-20 文件名可以泄露身份`的旧接口退役状态。
- 2026-12-10：建立历史经验表与当前执行窗口证据汇编。
