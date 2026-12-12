# 为公开评价提供有期限的图片读取

## 1. 定位

VM 私有评价图片可安全读取。完成 RV-5 评价图片不暴露作者或文件键；依赖匿名存储夹具。

## 2. 合同

**先读**

- [评价交付计划](../../review-delivery-plan.md#rv-5-评价图片不暴露作者或文件键)：权限和数据边界是什么？
- [列表投影](../../../maikede-backend/apps/backend/src/lib/review-store.ts)：哪些字段曾是服务商键？
- [旧图片交换](../../../maikede-backend/apps/backend/src/api/store/products/[id]/reviews/images/route.ts)：什么接口返回直接地址？
- [凭证现状](../../../maikede-backend/apps/backend/src/lib/review-public.ts)：哪里签发和验证？

**已定**：列表保留 `image_count`，增加 `media` 数组 `{ index, token }`；不再返回 `image_ids` 或旧 `image_token`。索引从零开始。

**已定**：新 GET `/store/products/:id/reviews/:review_id/media/:index?token=` 由文件服务流式返回。先核对公开状态、产品、索引和当前存储键。旧图片 POST 停止返回内容。

**已定**：HMAC-SHA256 绑定商品、评价、索引、当前键、截止；期限五分钟。`REVIEW_IMAGE_SECRET` 至少 32 字节；缺配置时只读文字。

**边界**：仅返回 JPEG、PNG、WebP，`no-store` 和 `nosniff`；不调用外部 URL。先保留历史文件，只经受控接口读取现有图，不重写对象。

**运行**：`npm run check:db -- --suite=review-http`、`npm run check`。

**停止条件**：任一响应暴露文件键、顾客标识、直接存储地址或支持越界读取时停止前台接线。

## 3. 步骤

1. 阅读合同并重述任务。
2. 增加公开投影泄漏及错范围红测。
3. 替换签发与流式接口。
4. 验证失效、隐藏和跨商品拒绝；核对图片字节。
5. 复跑门禁并提交。

## 4. 用例

| 输入 | 预期 | 入口 |
| --- | --- | --- |
| 公开带图评价 | 公开载荷只有位置和凭证 | 隔离 HTTP |
| 正确凭证 | 200，内容和 MIME 类型正确，不重定向 | 隔离 HTTP |
| 错商品、错图或过期 | 不返回图片 | 隔离 HTTP |
| 图片变更或评价不公开 | 原凭证不能取图 | 隔离 HTTP |
| 未配置签名密钥 | 文字可读，媒体不可读 | 隔离 HTTP |
