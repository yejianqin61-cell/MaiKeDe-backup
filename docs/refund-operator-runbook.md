# 自托管退款操作员配置

2026-12-10 · V1

**默认无人可读或写受管退款。** 自托管未安装 Medusa RBAC 时，部署方分别设置读、写名单。配置不会重置已存在的意图或账本。

## 如何授权与撤权？

1. 从后台人员记录确认 Medusa 用户 ID。使用 `user_` 开头的内部 ID，不填邮箱或姓名。
2. 在服务端部署环境设置 `REFUND_OPERATOR_READ_IDS` 和 `REFUND_OPERATOR_WRITE_IDS`；每项用逗号分隔多个 ID。
3. 只读人员只进入读名单。使用退款页面执行退款的运营人员进入两个名单。
4. 更新后台各实例，并让进程重新加载环境。撤权时从相应名单删除 ID；两项都清空则阻止全部受管退款操作。
5. 在隔离环境用同类测试身份复验：只读身份可查看，写请求返回 403；名单均空时两类请求都返回 403。

示例中的 ID 是占位符，不能直接用于部署：

```dotenv
REFUND_OPERATOR_READ_IDS=user_EXAMPLE_READER,user_EXAMPLE_OPERATOR
REFUND_OPERATOR_WRITE_IDS=user_EXAMPLE_OPERATOR
```

[部署模板](../maikede-backend/apps/backend/.env.template)默认留空。已安装 RBAC 时不使用此名单。
此时质控仍采用读取 `refund:read`、写入 `refund:create` 与 `order:update`，须在该环境独立复验。

## 遇到未确认的退款怎么办？

撤权不改变执行结果。不要清除账本、换业务键重试或重新打开原生退款入口。
如果此前断线且结果未知，由具备权限的运营查看原意图并按原对账流程处理。

## 怎样复跑本地门禁？

从仓库根目录顺序运行以下命令，不需要商户凭证。数据库命令只使用本机专用 PostgreSQL 容器，浏览器使用本地 Mock API。

```shell
npm run check
npm run check:refunds
npm run check:refund-browser
npm run check:db -- --suite=review-http
```

这些门禁不执行真实退款，也不证明生产角色或已安装 RBAC 的授权生效。部署后的这两项验证单独记录。
