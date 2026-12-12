$ErrorActionPreference = 'Stop'
$doc = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\certification-publish-gate.md'
$t = [System.IO.File]::ReadAllText($doc)

$oldLead = '> [r6-mixed-alternatives-fix.md](r6-mixed-alternatives-fix.md)。本记录第 3–4 节描述的是首次提交 `9768646` 时的状态；'
$newLead = '> [r6-mixed-alternatives-fix.md](r6-mixed-alternatives-fix.md)。测试侧 2026-12-01 01:05 的独立复验 28/28 通过，见 [r6-recheck-2026-12-01.md](r6-recheck-2026-12-01.md)。本记录第 3–4 节描述的是首次提交 `9768646` 时的状态；'
if (-not $t.Contains($oldLead)) { throw 'update block not found' }
$t = $t.Replace($oldLead, $newLead)

$oldRow = '| 2026-12-01：published 行被拦且不落库、draft 行正常创建（`evidence/b2r6fix/02-admin-api-run.json` D1–D5） |'
$newRow = '| 2026-12-01：published 行被拦且不落库、draft 行正常创建（`evidence/b2r6fix/02-admin-api-run.json` D1–D5）；测试侧独立复验 28/28，含导入 CSV 的 metadata 必须是合法 JSON（`evidence/b2r6r/`） |'
if (-not $t.Contains($oldRow)) { throw 'import row not found' }
$t = $t.Replace($oldRow, $newRow)

$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($doc, $t, $utf8)
"updated $doc"
Select-String -LiteralPath $doc -Pattern 'r6-recheck-2026-12-01' | ForEach-Object { "$($_.LineNumber): $($_.Line.Trim())" }
