$ErrorActionPreference = "Continue"
$repo = "C:\Users\USER\Desktop\MaikeDe"
$scratch = "$repo\.b2x2-scratch"
$out = "$scratch\12-run-api2.txt"
$base = "http://127.0.0.1:9300"
"" | Out-File -Encoding utf8 $out
"# corrected independent recheck, HEAD c743b22, server $base" | Out-File -Append -Encoding utf8 $out
"# started: $((Get-Date).ToString('o'))" | Out-File -Append -Encoding utf8 $out
$env:B2X2_PASSWORD = "B2x2Recheck!2026"
$apiOut = & node "$scratch\b2x2-api2.mjs" $base "$scratch\13-api2-run.json" 2>&1
$apiCode = $LASTEXITCODE
$apiOut | ForEach-Object { $_ } | Out-File -Append -Encoding utf8 $out
"# api exit code: $apiCode" | Out-File -Append -Encoding utf8 $out

Set-Location "$repo\maikede-backend\apps\backend"
"## DB probe after (read-only, direct Postgres)" | Out-File -Append -Encoding utf8 $out
$env:B2X2_DB_OUT = "$scratch\14-db-after.json"
$after = & npx medusa exec ./.b2x2-scratch/db-probe.ts 2>&1
$afterCode = $LASTEXITCODE
$after | ForEach-Object { $_ } | Out-File -Append -Encoding utf8 "$scratch\14-db-after.txt"
"# db probe exit code: $afterCode" | Out-File -Append -Encoding utf8 $out
"# finished: $((Get-Date).ToString('o'))" | Out-File -Append -Encoding utf8 $out
