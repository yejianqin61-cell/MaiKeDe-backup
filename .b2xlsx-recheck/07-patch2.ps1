$ErrorActionPreference = "Continue"
$root = "C:\Users\USER\Desktop\MaikeDe"
$src = Join-Path $root ".b2xlsx-recheck"
Set-Location $root
$lines = New-Object System.Collections.Generic.List[string]
function L($s) { $lines.Add($s) }
cmd /c "node `"$src\07-patch2.cjs`" > `"$src\07-patch2-stdout.txt`" 2>&1"
L ("patch exit=" + $LASTEXITCODE)
L ((Get-Content (Join-Path $src "07-patch2-stdout.txt") -Raw -Encoding UTF8))
cmd /c "git add `"docs/tasks/phase-b2/excel-import-acceptance.md`" > `"$src\07-add.txt`" 2>&1"
L ("add exit=" + $LASTEXITCODE)
cmd /c "git commit --amend --no-edit > `"$src\07-amend.txt`" 2>&1"
L ("amend exit=" + $LASTEXITCODE)
L ((git log -1 --format="%H %s" 2>&1 | Out-String).Trim())
L ((git show --numstat --format="" HEAD -- docs/tasks/phase-b2/excel-import-acceptance.md 2>&1 | Out-String).Trim())
L "== status =="
L ((git status --porcelain=v1 2>&1 | Out-String).Trim())
L "DONE"
[System.IO.File]::WriteAllText((Join-Path $src "07-log.txt"), ($lines -join "`r`n"), (New-Object System.Text.UTF8Encoding($false)))
