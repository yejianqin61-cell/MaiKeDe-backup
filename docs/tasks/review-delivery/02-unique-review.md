# 用数据库裁决并发评价

## 1. 定位

V1 评价与问答 API 可复跑。兑现 RV-2 同一客户同一商品只评一次；先有能写入真实评价的隔离夹具。

## 2. 合同

**先读**

- [实施计划](../../review-delivery-plan.md)：旧重复行如何处理？
- [评价模型](../../../maikede-backend/apps/backend/src/modules/review/models/review.ts)：哪些字段持久化？
- [评价工作流](../../../maikede-backend/apps/backend/src/workflows/review.ts)：哪里创建评价和链接文件？
- [评价链接定义](../../../maikede-backend/apps/backend/src/links)：如何核对历史归属？

**已定**：新增评价行归属字段与 `(customer_id, product_id)` 唯一约束；在新迁移按两条原链接回填，不改旧迁移。

**已定**：由唯一约束判定重复并返回 409；不得把其他数据库错误变成 409。失败上传必须补偿，公开 DTO 不加身份字段。

**边界**：隔离 Medusa HTTP 加持久状态核对；仅测试资料运行回填。遇到歧义、缺失归属或历史重复，停止迁移，不丢弃旧行。

**运行**：`npm run check:db -- --suite=review-http`、`npm run check`。

## 3. 步骤

1. 阅读合同并概括本任务。
2. 加入并发 HTTP 红测，提交可复现断言。
3. 增加归属、回填和唯一约束。
4. 将冲突映射为 409；确认失败补偿。
5. 核对迁移、同组合及不同组合的持久结果。
6. 跑合同命令并提交。

## 4. 用例

| 输入 | 预期 | 入口 |
| --- | --- | --- |
| 同一买家同一商品 8 写 | 一个 201，七个 409，一条可见记录 | Medusa HTTP |
| 两位合格买家评同商品 | 双方都成功 | Medusa HTTP |
| 一位买家评两件已购商品 | 双方都成功 | Medusa HTTP |
| 旧评价存在完整关系 | 保留评价 ID 并回填原归属 | 隔离 PostgreSQL |
| 旧评价归属缺失或重复 | 回填停止且不删行 | 隔离 PostgreSQL |
}
