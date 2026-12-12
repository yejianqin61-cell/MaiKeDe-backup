
## 复核（提交 `775c759`）：Excel 段签收

2026-11-30 19:39–19:47，新加坡时间。由测试侧独立执行：自建样例、本地开发库（postgres `127.0.0.1:55435/medusa_maikede`），未连生产环境、未改后端/前端代码、未改 Phase A / B1 文件。证据在 `evidence/b2xc/`。

### 结论

**Excel 段（`.xlsx` 直接导入 + 导出往返 + 属性模板）签收。** 提交 `775c759` 的 `.xlsx` 解码薄适配在我自己的样例上复跑全部判据通过：`.xlsx` 直接作为输入、退出码 0、库内双语 metadata / 两级类目 / M/L 两个 SKU 齐全、货币字段精确为 `usd`、导出可再导入且 0 新增、属性模板可直接导入。

**同时记录一个与 Excel 段无关但必须先修的缺陷：普通 `.csv` 走 CRLF 行尾时，最后一列会被静默加上 `\r`，落到价格币种上就是 `usd\r`。** 这不是 `.xlsx` 路径的问题（解码器固定用 LF），但 Excel 的「CSV UTF-8」另存正是 CRLF，运营按模板另存 CSV 就会踩到，所以列为 B2 收尾前的阻断级缺陷（详见下方“CRLF 缺陷”），修复后我用同一份样例回归。

下方“Excel 段未验收”的结论仅适用于提交 `87c1bfc` 时点。

### 我用的样例

不共用被测解码器的代码，另写了一个基于 Node 内置 `zlib` 无关实现的 zip/OpenXML 构造器，直接产出合法 `.xlsx`（`PK\x03\x04`、inlineStr 单元格），样例为虚构商品：

| 文件 | 内容 | 字节 |
| --- | --- | --- |
| `fixtures/b2xc-own.xlsx` | 2 商品 × M/L，模板列序，双语 + 认证预留字段 | 9,824 |
| `fixtures/b2xc-reordered.xlsx` | 1 商品 × M/L，列重排为 12 列、表头上方有标题行与空行 | 5,452 |
| `fixtures/b2xc-multiline.xlsx` | 1 商品 × M/L，描述单元格内含 CRLF | 6,896 |
| `fixtures/b2xc-no-handle.xlsx` | 无 `Product Handle` 表头的工作簿（负例） | 1,970 |
| `fixtures/b2xc-crlf.csv` | 同模板列序的普通 CSV，CRLF + BOM（CRLF 探针） | 1,385 |

### 实跑（工作目录 `maikede-backend/apps/backend`）

| # | 做什么 | 退出码 | 数据库/导出实值 |
| --- | --- | --- | --- |
| S0 | 基线直查 | 0 | 17 商品 / 45 SKU |
| R1 | 自建 `.xlsx` 从零导入 | 0 | 解码 4 行 / 27 列；**创建 2 商品 / 4 SKU**；导出 4 行；同进程再导入 0 新增、跳过 2 |
| R2 | 同文件新进程再导入 | 0 | **0 新增 / 跳过 2**；库内 19 商品 / 49 SKU |
| R3 | 把导出 CSV 当输入再导入 | 0 | 解析 2 商品、**0 新增**；metadata 与首次导出逐字节一致 |
| R4 | 列重排 + 标题行 + 空行的工作簿 | 0 | 解码 2 行 / 12 列；创建 1 商品 / 2 SKU；重复 0 新增 |
| R5 | **普通 CSV + CRLF + BOM** | 0 | 创建 1 商品 / 2 SKU；**币种 `usd\r`（hex `7573640d`）** —— 见缺陷 |
| R6 | 无 `Product Handle` 表头的工作簿 | **1** | `b2xc-no-handle.xlsx: no worksheet has a "Product Handle" header row`，零写入 |
| R7a | 属性模板按仓库原字节导入（LF，3 行） | 0 | 创建 1 商品 / 2 SKU；币种 `usd`（hex `757364`）；重复 0 新增 |
| R7b | 同一模板规范化为 LF 后导入（对照） | 0 | 同上，创建 1 / 2 |
| R8 | 描述单元格内含 CRLF 的工作簿 | 0 | 创建 1 商品 / 2 SKU，未串列（标题/元数据/类目/SKU 均正确） |

### 数据库核对（直查，非日志断言）

| 项 | 结果 |
| --- | --- |
| 两级类目 | `maikede-b2xc-gallery-coat` 等每个商品恰好 2 个类目：`Workwear`（父）+ `Jackets`（`parent_category_id` 指回 Workwear） |
| 规格 | 每个商品 M/L 两个 SKU，7 个商品共 14 个 SKU 互不重复 |
| 双语 metadata | `title_en` / `title_zh` / `description_en` / `description_zh` 四个键齐全，中文为原文（画廊外套、泊位衬衫、码头马甲、回车外套、灯笼长裤、模板样品），非乱码 |
| 认证预留字段 | `certification_type=OEKO-TEX`、`certification_number=B2XC-2026-001`、`certification_valid_until=2027-12-31` 原样落库；未填的留空字符串也保留键 |
| 币种（`.xlsx` 路径） | `usd`，hex `757364`，无尾随字符 |
| 币种（CRLF 的 `.csv` 路径） | `usd\r`，hex `7573640d` —— 缺陷复现 |
| 库内总量 | 复核后 24 商品 / 59 SKU，比基线多 7 商品 / 14 SKU，与 7 次成功创建一致，无多余商品 |

### 导出核对（独立解析）

另写一个不依赖 `json-2-csv` 的 RFC4180 解析器读导出文件并断言，结果 `failures: []`：

- 4 行、2 个 handle、每商品 M/L 两个不同 SKU、选项值 `M`/`L` 正确；
- `Product Metadata` 列存在，双语的 `title_zh`/`description_zh` 含中文，认证字段在导出中原样保留；
- 每个商品两个类目 id 且互不相同；
- 导出 → 再导入后的 metadata 与首次导出逐字节一致；
- 价格单元格往返为 `31.5` / `22` / `29.99`，无单位漂移（未出现 ×100）。

一处观察（不影响签收）：导出的 `Product Category 1` 是子类目、`Product Category 2` 是父类目，与模板填写顺序相反；两个 id 都在，重新导入后父子关系仍正确。

### CRLF 缺陷（阻断级，待后端修复）

**最小复现**（`maikede-backend/apps/backend`，PowerShell）：

```powershell
$env:B2_CSV_FILE   = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xc\fixtures\b2xc-crlf.csv'
$env:B2_CSV_EXPORT = 'C:\Users\USER\Desktop\MaikeDe\.b2xlsx-accept\crlf-export.csv'
npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts
```

- **预期**：`currency_code` 为 `usd`。
- **实际**：退出码 0、商品正常创建，但两个变体价格币种都是 `"usd\r"`（hex `7573640d`），导入不报错。
- **根因**：`b2-csv-import-export.ts` 的 `readSource` 对非 `.xlsx` 输入直接 `buffer.toString("utf8")`，不规范化行尾；原生 `convertCsvToJson` 调用 `json-2-csv` 的 `csv2json` 且未覆盖 `delimiter.eol`，其默认值是 `\n`（`json-2-csv/lib/constants.js`），`splitLines` 在 `\n` 处切行时把前一个 `\r` 留在该行最后一列的值里。按模板列序，最后一列正是 `Variant Price USD`，于是币种被污染。
- **为什么 `.xlsx` 不受影响**：`lib/xlsx-to-csv.ts` 拼行固定用 LF。
- **影响面**：Excel「另存为 CSV UTF-8」产出的就是 CRLF，运营按模板另存 CSV 会静默写入错误币种；BOM 本身无影响（入口已剥）。
- **建议最小修法**（未改代码，属后端职责）：`readSource` 的非 `.xlsx` 分支返回 `buffer.toString("utf8").replace(/\r\n?/g, "\n")`；或在包装层给 `csv2json` 传 `delimiter: { eol: "\r\n" }` 并同时兼容 LF。修复后请用上面同一份样例与 `b2xc-own.xlsx` 各回归一次。

### 未验证 / 边界

- 属性模板的必填与格式规则仍只是文档约定：脚本不逐行校验 handle/SKU 唯一性、必填缺失或列名拼写（沿用原记录）。
- 多工作表只取首个含 `Product Handle` 的表；公式取缓存值、日期按序列号读入，本次未专门验证。
- 真实商品数据、图片与 SKU 级条码列、`Product Tag` 列、`.xlsx` 导出（仍导 CSV）未验证。
- 已存在商品只跳过不更新，合并/更新策略未做。
- 全项目 `tsc` 仍被其他现有文件错误阻断；本次未改代码，未跑 lint（后端已在 `775c759` 记录 lint 0 error / 10 warning）。
- 本次复核新增 7 个虚构商品（`maikede-b2xc-gallery-coat`、`-berth-shirt`、`-dock-vest`、`-crlf-coat`、`-lantern-pant`、`b2-template-recheck-a`、`b2-template-recheck-b`），可按 handle 用 `deleteProductsWorkflow` 清理；未删除是因为它们是本次数据核对的证据。其中 `-crlf-coat` 的币种是缺陷证据，清理前请保留。

### 复现命令

```powershell
# 全部判据（需要能连本地开发库）
powershell -ExecutionPolicy Bypass -File C:\Users\USER\Desktop\MaikeDe\.b2xlsx-recheck\02-run-all.ps1
node C:\Users\USER\Desktop\MaikeDe\.b2xlsx-recheck\03-check-exports.cjs
```

脚本与样例副本已随证据提交：`evidence/b2xc/tools/`、`evidence/b2xc/fixtures/`。
