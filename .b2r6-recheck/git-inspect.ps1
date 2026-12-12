$ErrorActionPreference = "Continue"
$log = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\git-inspect.txt"
Set-Location C:\Users\USER\Desktop\MaikeDe
$lines = @()
$lines += "=== HEAD ==="
$lines += (git rev-parse HEAD 2>&1 | Out-String)
$lines += "=== LOG ==="
$lines += (git log --oneline -10 2>&1 | Out-String)
$lines += "=== STATUS ==="
$lines += (git status --porcelain 2>&1 | Out-String)
$lines += "=== REMOTE/BRANCH ==="
$lines += (git branch -vv 2>&1 | Out-String)
$lines -join "`r`n" | Set-Content -Encoding utf8 $log
