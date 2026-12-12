$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$env:B2X_PORT = "9100"
$env:B2X_OUT = "$out\04-http-run.json"
$logFile = "$out\04-http-run.txt"
"# command: node C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\http-check.mjs (PORT 9100)" | Set-Content -Encoding utf8 $logFile
"# git HEAD: $(git -C C:\Users\USER\Desktop\MaikeDe rev-parse --short HEAD)" | Add-Content -Encoding utf8 $logFile
"# started: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
$output = & node "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\http-check.mjs" 2>&1
$code = $LASTEXITCODE
$output | ForEach-Object { $_ } | Add-Content -Encoding utf8 $logFile
"# EXIT CODE: $code" | Add-Content -Encoding utf8 $logFile
"# finished: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
