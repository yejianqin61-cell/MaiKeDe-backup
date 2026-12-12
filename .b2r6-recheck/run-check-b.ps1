$ErrorActionPreference = "Continue"
$work = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
$src = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\check-r6b.ts"
$dst = Join-Path $work ".b2r6-recheck\check-r6b.ts"
Copy-Item -Force $src $dst
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
Set-Location $work
$env:B2R6X_OUT2 = "$out\02-run.json"
$logFile = "$out\02-probe-run.txt"
"# command: npx medusa exec ./.b2r6-recheck/check-r6b.ts" | Set-Content -Encoding utf8 $logFile
"# cwd: $work" | Add-Content -Encoding utf8 $logFile
"# git HEAD: $(git -C C:\Users\USER\Desktop\MaikeDe rev-parse --short HEAD)" | Add-Content -Encoding utf8 $logFile
"# started: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
$output = & npx medusa exec ./.b2r6-recheck/check-r6b.ts 2>&1
$code = $LASTEXITCODE
$output | ForEach-Object { $_ } | Add-Content -Encoding utf8 $logFile
"# EXIT CODE: $code" | Add-Content -Encoding utf8 $logFile
"# finished: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
