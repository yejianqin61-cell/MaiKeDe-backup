# 独立 PostgreSQL 测试入口

## 1. 任务处于哪里？

退款安全阶段先证明写入测试不会碰业务库。本任务落实 RS-1 隔离验证。
前置是 `bb0f6de`；后续账本与接口集成依赖此入口。默认用全新 PostgreSQL 16 容器，不复用开发库。
仅实现测试工具，不修改业务模型或现有数据库。

## 2. 开发者需要知道什么？

**先读**
- [阶段计划](../../refund-safety-plan.md) — 哪些资源可以创建和清理？
- [根质量入口](../../../scripts/quality.mjs) — 门禁如何返回失败并沉淀报告？
- [Jest 启动器](../../../maikede-backend/apps/backend/scripts/run-jest-tests.js) — 如何指定集成套件？
- 安装版 `@medusajs/test-utils/AGENTS.md` — dbName、模板库和环境配置怎样隔离？

**已确定**
- 创建 scripts/isolated-postgres.mjs、scripts/test-database.mjs；公共校验为 validateTestDatabaseTarget、createOwnedDatabaseName、assertFreshDatabases、validateLocalDockerEndpoint、buildIsolatedTestEnv；不读取业务 .env。
- 默认 Docker 启动缓存的 postgres:16-alpine（pull=never），绑定127.0.0.1随机端口、随机凭证和归属标签；先验证daemon为本地pipe/socket并固定host，只停止拥有相同随机标签的容器。
- 外部CI给 MAIKEDE_TEST_DATABASE_URL、MAIKEDE_TEST_DATABASE_OWNED=1，只接受回环 postgres 库，无 ?/#。子进程清理继承配置；NODE_ENV=test 且 MAIKEDE_TEST_ISOLATED=1 时跳过业务 dotenv。
- 库名固定前缀 maikede_test_refund_ 加 24 位随机十六进制，启动前确认库和模板不存在；只允许 probe、failure-probe（固定退出7）、module、http、generate-refund 模式，不接受 shell 命令或 URL query 参数。

**范围与入口**
- 仅根 scripts、package.json、tests/quality 的环境用例和必要测试配置；公共入口是隔离启动命令。

**运行**
- `node --test tests/quality/test-database.test.mjs`
- `npm run check:db -- --suite=probe`，然后 `npm run check`。

**未知与停止条件**
- 若 Docker 不可用且无显式测试实例，返回非零，不回退业务库；若库已存在或归属不明，停止。

## 3. 工作流程

1. 阅读第二部分，用一句话重述任务。
2. 为远程地址和缺归属的拒绝写失败测试并单独提交。
3. 实现配置校验与拥有资源清单，跑通拒绝用例。
4. 用新容器创建随机库，经两个独立连接验证探针读写并清理自己的资源。
5. 添加模块和 HTTP 固定套件的调度，不运行尚未交付的套件。
6. 验证命令失败非零和资源清理，运行门禁后提交修复；禁止代码注释。

## 4. 测试用例

| 场景 | 输入 | 预期 | 入口 |
| --- | --- | --- | --- |
| 远程地址 | postgres.example.invalid | 拒绝，零创建操作 | 配置校验 |
| 未声明归属 | 回环 URL，无 OWNED=1 | 拒绝 | 配置校验 |
| 已有库 | 目标或模板已存在 | 停止，不删除或重置 | 启动命令 |
| 默认隔离 | 无外部 URL，Docker 可用 | 唯一容器、随机库、两个连接读回值 19 | probe |
| 失败清理 | 测试子进程退出 7 | 命令失败，只清理其拥有的资源 | 启动命令 |
