$ErrorActionPreference = "Continue"
$repo = "C:\Users\USER\Desktop\MaikeDe"
$backend = "$repo\maikede-backend\apps\backend"
$scratch = "$repo\.b2x2-scratch"
$out = "$scratch\04-run-api.txt"
$base = "http://127.0.0.1:9300"
$pw = "B2x2Recheck!2026"

"" | Out-File -Encoding utf8 $out
"# independent recheck run, HEAD c743b22, server $base" | Out-File -Append -Encoding utf8 $out
"# started: $((Get-Date).ToString('o'))" | Out-File -Append -Encoding utf8 $out

Set-Location $backend

"## create the sample admin user (idempotent)" | Out-File -Append -Encoding utf8 $out
$userOut = & npx medusa user -e b2x2-recheck@example.invalid -p $pw 2>&1
$userCode = $LASTEXITCODE
$userOut | ForEach-Object { $_ } | Out-File -Append -Encoding utf8 $out
"# user exit code: $userCode" | Out-File -Append -Encoding utf8 $out

"## DB probe before" | Out-File -Append -Encoding utf8 $out
$env:B2X2_DB_OUT = "$scratch\05-db-before.json"
$before = & npx medusa exec ./.b2x2-scratch/db-probe.ts 2>&1
$beforeCode = $LASTEXITCODE
$before | ForEach-Object { $_ } | Out-File -Append -Encoding utf8 "$scratch\05-db-before.txt"
"# db probe before exit code: $beforeCode" | Out-File -Append -Encoding utf8 $out

"## Admin API checks" | Out-File -Append -Encoding utf8 $out
$env:B2X2_PASSWORD = $pw
$apiOut = & node "$scratch\b2x2-api.mjs" $base "$scratch\06-api-run.json" 2>&1
$apiCode = $LASTEXITCODE
$apiOut | ForEach-Object { $_ } | Out-File -Append -Encoding utf8 $out
"# api exit code: $apiCode" | Out-File -Append -Encoding utf8 $out

"## DB probe after" | Out-File -Append -Encoding utf8 $out
$env:B2X2_DB_OUT = "$scratch\07-db-after.json"
$after = & npx medusa exec ./.b2x2-scratch/db-probe.ts 2>&1
$afterCode = $LASTEXITCODE
$after | ForEach-Object { $_ } | Out-File -Append -Encoding utf8 "$scratch\07-db-after.txt"
"# db probe after exit code: $afterCode" | Out-File -Append -Encoding utf8 $out
"# finished: $((Get-Date).ToString('o'))" | Out-File -Append -Encoding utf8 $out
