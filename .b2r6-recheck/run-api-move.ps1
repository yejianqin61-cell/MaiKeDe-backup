$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$env:B2X_BASE = "http://localhost:9100"
$env:B2X_OUT = "$out\07b-api-category-move.json"
$logFile = "$out\07b-api-category-move.txt"
"# command: node C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\api-move.mjs (Admin API on :9100)" | Set-Content -Encoding utf8 $logFile
"# started: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
$output = & node "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\api-move.mjs" 2>&1
$code = $LASTEXITCODE
$output | ForEach-Object { $_ } | Add-Content -Encoding utf8 $logFile
"# EXIT CODE: $code" | Add-Content -Encoding utf8 $logFile
"# finished: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
