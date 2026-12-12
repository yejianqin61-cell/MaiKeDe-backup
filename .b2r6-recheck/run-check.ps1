$ErrorActionPreference = "Continue"
$work = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
$src = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\check-r6.ts"
$dst = Join-Path $work ".b2r6-recheck\check-r6.ts"
New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
Copy-Item -Force $src $dst
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
New-Item -ItemType Directory -Force -Path $out | Out-Null
Set-Location $work
$env:B2R6X_OUT = "$out\00-run.json"
$logFile = "$out\01-recheck-run.txt"
"# command: npx medusa exec ./.b2r6-recheck/check-r6.ts" | Set-Content -Encoding utf8 $logFile
"# cwd: $work" | Add-Content -Encoding utf8 $logFile
"# git HEAD: $(git -C C:\Users\USER\Desktop\MaikeDe rev-parse --short HEAD)" | Add-Content -Encoding utf8 $logFile
"# script: copy of C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\check-r6.ts" | Add-Content -Encoding utf8 $logFile
"# started: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
$output = & npx medusa exec ./.b2r6-recheck/check-r6.ts 2>&1
$code = $LASTEXITCODE
$output | ForEach-Object { $_ } | Add-Content -Encoding utf8 $logFile
"# EXIT CODE: $code" | Add-Content -Encoding utf8 $logFile
"# finished: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
