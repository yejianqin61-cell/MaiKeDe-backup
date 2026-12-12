$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = "$repo\.b2x2-scratch"
$out = "$scratch\23-run-api3.txt"
"# B2/R-6 corrected recheck run 3, HEAD c743b22, server http://127.0.0.1:9300" | Out-File -Encoding utf8 $out
"# started: $((Get-Date).ToString('o'))" | Out-File -Append -Encoding utf8 $out
$env:B2X2_PASSWORD = 'B2x2Recheck!2026'
& node "$scratch\b2x2-api3.mjs" 'http://127.0.0.1:9300' "$scratch\24-api3-run.json" *>&1 | Out-File -Append -Encoding utf8 $out
"# api exit code: $LASTEXITCODE" | Out-File -Append -Encoding utf8 $out

Set-Location "$repo\maikede-backend\apps\backend"
"## DB probe after (read-only, direct Postgres)" | Out-File -Append -Encoding utf8 $out
$env:B2X2_DB_OUT = "$scratch\25-db-after.json"
& npx medusa exec ./.b2x2-scratch/db-probe.ts *>&1 | Out-File -Append -Encoding utf8 "$scratch\25-db-after.txt"
"# db probe exit code: $LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
"# finished: $((Get-Date).ToString('o'))" | Out-File -Append -Encoding utf8 $out
