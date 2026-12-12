$ErrorActionPreference = "Continue"
$work = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
New-Item -ItemType Directory -Force -Path (Join-Path $work ".b2r6-recheck") | Out-Null
Copy-Item -Force "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\check-r6c.ts" (Join-Path $work ".b2r6-recheck\check-r6c.ts")
Set-Location $work
$env:B2R6X_OUT3 = "$out\05-move-run.json"
$logFile = "$out\05-move-run.txt"
"# command: npx medusa exec ./.b2r6-recheck/check-r6c.ts" | Set-Content -Encoding utf8 $logFile
"# git HEAD: $(git -C C:\Users\USER\Desktop\MaikeDe rev-parse --short HEAD)" | Add-Content -Encoding utf8 $logFile
"# started: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
$output = & npx medusa exec ./.b2r6-recheck/check-r6c.ts 2>&1
$code = $LASTEXITCODE
$output | ForEach-Object { $_ } | Add-Content -Encoding utf8 $logFile
"# EXIT CODE: $code" | Add-Content -Encoding utf8 $logFile
"# finished: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
