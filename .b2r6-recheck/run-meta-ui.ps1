$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$env:B2X_BASE = "http://localhost:9100"
$env:B2X_OUT = "$out\09-admin-save.json"
$logFile = "$out\09-admin-save.txt"
"# command: node .b2r6-recheck\admin-ui-path.mjs (Admin API :9100, fields as the admin product page sends)" | Set-Content -Encoding utf8 $logFile
"# started: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
$o = & node "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\admin-ui-path.mjs" 2>&1
"# exit: $LASTEXITCODE" | Add-Content -Encoding utf8 $logFile
$o | ForEach-Object { $_ } | Add-Content -Encoding utf8 $logFile
"# finished: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
