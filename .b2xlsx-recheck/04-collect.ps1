$ErrorActionPreference = "Stop"
$root = "C:\Users\USER\Desktop\MaikeDe"
$src = Join-Path $root ".b2xlsx-recheck"
$ev = Join-Path $root "docs\tasks\phase-b2\evidence\b2xc"
$log = Join-Path $src "04-collect-log.txt"
Set-Content -Path $log -Value ("start " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz")) -Encoding UTF8
function L($s) { Add-Content -Path $log -Value $s -Encoding UTF8 }

$docs = Join-Path $root "docs\tasks\phase-b2\excel-import-acceptance.md"
$marker = "## 复核（提交 ``775c759``）：Excel 段签收"
$content = [System.IO.File]::ReadAllText($docs, [System.Text.Encoding]::UTF8)
if ($content.Contains($marker)) {
  $idx = $content.IndexOf($marker)
  $content = $content.Substring(0, $idx)
  L "truncated previous appendix"
}
$appendix = [System.IO.File]::ReadAllText((Join-Path $src "appendix.md"), [System.Text.Encoding]::UTF8)
$sep = if ($content.EndsWith("`n")) { "" } else { "`r`n" }
$merged = $content + $sep + $appendix.Replace("`r`n", "`n").Replace("`n", "`r`n")
[System.IO.File]::WriteAllText($docs, $merged, (New-Object System.Text.UTF8Encoding($false)))
L ("appendices merged, bytes=" + (Get-Item $docs).Length)

New-Item -ItemType Directory -Force -Path (Join-Path $ev "fixtures") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $ev "tools") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $ev "db") | Out-Null

$fixtures = @("b2xc-own.xlsx", "b2xc-reordered.xlsx", "b2xc-multiline.xlsx", "b2xc-no-handle.xlsx", "b2xc-crlf-lf.csv", "b2xc-crlf.csv", "b2-attribute-template-a.csv", "b2-attribute-template-b.csv", "build.json")
foreach ($f in $fixtures) { Copy-Item (Join-Path $src "fixtures\$f") (Join-Path $ev "fixtures\$f") -Force }
Copy-Item (Join-Path $src "01-build-own-xlsx.cjs") (Join-Path $ev "tools\01-build-own-xlsx.cjs") -Force
Copy-Item (Join-Path $src "readback.ts") (Join-Path $ev "tools\readback.ts") -Force
Copy-Item (Join-Path $src "03-check-exports.cjs") (Join-Path $ev "tools\03-check-exports.cjs") -Force
Copy-Item (Join-Path $src "02-run-all.ps1") (Join-Path $ev "tools\02-run-all.ps1") -Force

$dbFiles = @("s0-baseline.json", "r1-db.json", "r2-db.json", "r4-db.json", "r5-db.json", "r7a-db.json", "r7b-db.json", "final-db.json")
foreach ($f in $dbFiles) { Copy-Item (Join-Path $src $f) (Join-Path $ev "db\$f") -Force }

$exports = @("r1-export.csv", "r2-export.csv", "r3-export.csv", "r4-export.csv", "r5-export.csv", "r7a-export.csv", "r7b-export.csv", "r8-export.csv", "r1-decoded.csv", "r4-decoded.csv", "r8-decoded.csv")
foreach ($f in $exports) { if (Test-Path (Join-Path $src $f)) { Copy-Item (Join-Path $src $f) (Join-Path $ev $f) -Force } }

$logLines = Get-Content (Join-Path $src "02-run-log.txt") -Encoding UTF8
Set-Content -Path (Join-Path $ev "01-run-log.txt") -Value ($logLines -join "`r`n") -Encoding UTF8
Set-Content -Path (Join-Path $ev "02-export-check.txt") -Value ((Get-Content (Join-Path $src "03-check-log.txt") -Encoding UTF8) -join "`r`n") -Encoding UTF8
Set-Content -Path (Join-Path $ev "03-repro-commands.txt") -Value (@(
  "Working dir: C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend",
  "Step 0 (baseline, read-only): npm exec -- medusa exec ./.b2xlsx-recheck-tmp/readback.ts via READBACK_OUT",
  "Steps R1..R8: powershell -ExecutionPolicy Bypass -File C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xc\tools\02-run-all.ps1",
  "Export assertions: node C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xc\tools\03-check-exports.cjs",
  "Note: 02-run-all.ps1 expects working files in C:\Users\USER\Desktop\MaikeDe\.b2xlsx-recheck; copy tools/fixtures there first if re-running from scratch."
) -join "`r`n") -Encoding UTF8
L "fixtures/tools/db/exports copied"

Set-Location $root
$status = (git status --porcelain=v1 2>&1 | Out-String).Trim()
L "== git status before commit =="
L $status
L "== backend probe script present? =="
L ([string](Test-Path (Join-Path $root "maikede-backend\apps\backend\src\scripts\b2x-recheck-dump.ts")))
L "DONE"
