$ErrorActionPreference = "Continue"
$work = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
Copy-Item -Force "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\check-r6d.ts" (Join-Path $work ".b2r6-recheck\check-r6d.ts")
Set-Location $work
$env:B2X_TID = "auto-01M8PHSJ7QCAQ6K439DKYWQ66E"
$env:B2R6X_OUT4 = "$out\06-import-transaction.json"
$logFile = "$out\06-import-transaction.txt"
"# command: npx medusa exec ./.b2r6-recheck/check-r6d.ts (reads the workflow record of the failed import auto-01M8PHSJ7QCAQ6K439DKYWQ66E)" | Set-Content -Encoding utf8 $logFile
"# started: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
$output = & npx medusa exec ./.b2r6-recheck/check-r6d.ts 2>&1
$code = $LASTEXITCODE
$output | ForEach-Object { $_ } | Add-Content -Encoding utf8 $logFile
"# EXIT CODE: $code" | Add-Content -Encoding utf8 $logFile
"# finished: $((Get-Date).ToString('o'))" | Add-Content -Encoding utf8 $logFile
