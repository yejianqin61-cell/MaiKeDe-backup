$ErrorActionPreference = "Continue"
$src = "C:\Users\USER\Desktop\MaikeDe\.b2xlsx-recheck"
$log = Join-Path $src "04-node-log.txt"
cmd /c "node `"$src\04-collect.cjs`" > `"$src\04-node-stdout.txt`" 2>&1"
[System.IO.File]::WriteAllText($log, ("exit=" + $LASTEXITCODE), (New-Object System.Text.UTF8Encoding($false)))