$ErrorActionPreference = "Continue"
$root = "C:\Users\USER\Desktop\MaikeDe"
$log = Join-Path $root ".b2xlsx-recheck\05-commit-log.txt"
$boss = $root + "\maikede-backend\apps\backend"
Set-Location $root
$lines = New-Object System.Collections.Generic.List[string]
function L($s) { $lines.Add($s) }
L ("at " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
L "== probe script gone? =="
L ([string](-not (Test-Path (Join-Path $boss "src\scripts\b2x-recheck-dump.ts"))))
L "== add =="
$add = (git add "docs/tasks/phase-b2/excel-import-acceptance.md" "docs/tasks/phase-b2/evidence/b2xc" 2>&1 | Out-String).Trim()
L ("add exit=" + $LASTEXITCODE)
if ($add) { L $add }
L "== staged files =="
L ((git diff --cached --name-status 2>&1 | Out-String).Trim())
L "== commit =="
$msg = @"
test(catalog): recheck B2 Excel import on 775c759 and sign off

Independent re-run on the backend .xlsx adapter: own workbooks (template
order, reordered columns with title row, multi-line cell, headerless
negative case) and the shipped attribute template. Import creates
2 products / 4 SKUs, repeat and export-reimport create 0, DB shows
two-level Workwear > Jackets, M/L SKUs, bilingual metadata, certification
fields and currency exactly usd. Export parse check has no failures.

Also documents a blocking defect outside the .xlsx path: plain CRLF CSV
stores the last column with a trailing CR, so the price currency becomes
usd\r silently. Repro and root cause included; no backend code changed.
"@
$commit = (git commit -m $msg 2>&1 | Out-String).Trim()
L ("commit exit=" + $LASTEXITCODE)
L $commit
L "== head =="
L ((git log -1 --format="%H %s" 2>&1 | Out-String).Trim())
L "== status after =="
L ((git status --porcelain=v1 2>&1 | Out-String).Trim())
L "DONE"
[System.IO.File]::WriteAllText($log, ($lines -join "`r`n"), (New-Object System.Text.UTF8Encoding($false)))
