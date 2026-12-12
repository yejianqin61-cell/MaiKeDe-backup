$ErrorActionPreference = "Continue"
$root = "C:\Users\USER\Desktop\MaikeDe"
$src = Join-Path $root ".b2xlsx-recheck"
Set-Location $root
$lines = New-Object System.Collections.Generic.List[string]
function L($s) { $lines.Add($s) }
cmd /c "node `"$src\06-patch.cjs`" > `"$src\06-patch-stdout.txt`" 2>&1"
L ("patch exit=" + $LASTEXITCODE)
L ((Get-Content (Join-Path $src "06-patch-stdout.txt") -Raw -Encoding UTF8))
$add = (git add "docs/tasks/phase-b2/excel-import-acceptance.md" 2>&1 | Out-String).Trim()
L ("add exit=" + $LASTEXITCODE)
$amend = (git commit --amend --no-edit 2>&1 | Out-String).Trim()
L ("amend exit=" + $LASTEXITCODE)
L $amend
L ((git log -1 --format="%H %s" 2>&1 | Out-String).Trim())
L ((git show --stat --format="%H" HEAD 2>&1 | Select-Object -First 3 | Out-String).Trim())
L ((git status --porcelain=v1 2>&1 | Out-String).Trim())
L "DONE"
[System.IO.File]::WriteAllText((Join-Path $src "06-patch-log.txt"), ($lines -join "`r`n"), (New-Object System.Text.UTF8Encoding($false)))
