# 持久退款账本与意图

## 1. 任务处于哪里？

本任务落实 RS-3 持久意图，保证 unknown 不释放可退额度。
前置是隔离 PostgreSQL 和授权门禁；执行工作流依赖本任务的 prepare、claim、finish、cancel、read 接口。
只操作新退款模块的表，不直接改原生 payment、capture、refund 表。

## 2. 开发者需要知道什么？

**先读**
- [阶段计划](../../refund-safety-plan.md) — 金额、状态和并发不变量是什么？
- [现有模块](../../../maikede-backend/apps/backend/src/modules/inquiry/service.ts) — 模块怎样注册和生成 CRUD？
- 安装版 `@medusajs/utils/dist/modules-sdk/decorators/inject-transaction-manager.js` — 怎样取得真实事务 manager？
- 安装版 `@medusajs/types/dist/dml/index.d.ts:221–243` — 怎样创建不受软删除影响的唯一索引？
- 安装版 payment 模块行锁实现 — 网关调用为什么不能放进锁事务？

**已确定**
- 新模块 refund_safety 包含 refund_budget、refund_intent；金额是最多 18 位的整数字符串分，按 BigInt 精确运算。
- budget 以 payment_id 唯一，保存 captured_minor、settled_minor、active_intent_id；意图保存 UUID 业务键、固定金额币种捕获、状态、固定截止、尝试标识及外部引用。
- prepare 短事务先按唯一主键插入 guard 再 FOR UPDATE；同键返回原记录，改金额冲突；其他非终态意图冲突；原生退款已存在而账本不存在时拒绝自动接管。
- dispatching/unknown 不再 claim POST；只允许 prepared 首次 claim。完成一次加 settled 并清 active；只有 prepared 可取消；唯一索引使用 where:null。

**范围与入口**
- 新模块、生成的新迁移、精确金额与状态逻辑及模块集成测试；不改已有迁移。

**运行**
- `npm run check:db -- --suite=module`
- `npm run check`；用同一隔离启动器生成新模块迁移，禁止连接开发库。

**未知与停止条件**
- 拿不到事务或无法锁 guard 时停止，不能退化为进程内 mutex；已有库、金额格式或归属不符时失败关闭。

## 3. 工作流程

1. 阅读第二部分并重述任务。
2. 先以真实模块接口写同键和并发预留失败测试，单独提交。
3. 定义模型、非部分唯一索引，生成新迁移并在隔离库应用。
4. 事务中实现 prepare 与首次 claim，HTTP 永远在提交后进行。
5. 逐项先红后绿加入完成、unknown 保持占额、取消与重启回读。
6. 运行模块并发、迁移、类型和根门禁后提交；禁止代码注释。

## 4. 测试用例

| 场景 | 输入 | 预期 | 入口 |
| --- | --- | --- | --- |
| 同键 | 19.99 付款、同 UUID、5.00 两次 | 同一意图，无第二次预留 | prepare |
| 改额 | 同 UUID 改为 6.00 | 冲突，原记录不变 | prepare |
| 并发 | 两连接对同付款各准备 15.00 | 最多一个成功，不超额 | prepare |
| 精确上限 | 已完成 10.00，再准备 10.00 | 超过 19.99，拒绝 | prepare |
| 未知与重启 | claim 后 unknown，重建模块实例 | 仍占额，不能新键退款或再次 POST claim | read、prepare、claim |
| 完成与取消 | finish 同意图两次；取消 prepared | settled 只加一次；取消已派发被拒 | finish、cancel |
